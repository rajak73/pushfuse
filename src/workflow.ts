import { type Runner, priceRunner } from '@pushfuse/core/pricing';
import { parse } from 'yaml';
import { type Context, Json, UNKNOWN, type Value, YOU, condition, resolve } from './expr.ts';
import { type EventName, type PushScenario, branchAllows, eventsFor, normaliseOn } from './triggers.ts';

type Dict = Record<string, unknown>;

export interface Workflow {
  /** Path from the repository root, with forward slashes. */
  path: string;
  name: string;
  text: string;
  on: unknown;
  jobs: Record<string, Dict>;
  concurrency: unknown;
}

/** One job that would run on one machine, after the matrix is expanded. */
export interface JobRun {
  workflow: string;
  jobId: string;
  /** Path of the workflow that the push started, which differs for reusable workflows. */
  startedBy: string;
  /** Name as GitHub shows it, such as "call / test". Expressions are left as they are written. */
  fullName: string;
  event: EventName;
  runner: Runner;
  /** Minutes after which GitHub stops the job. */
  timeout: number;
  timeoutSet: boolean;
  /** Set when a newer push stops this job. */
  cancelledByNewerPush: boolean;
  /** It, or a job it needs, has an `if:` that depends on something only known at run time, such as a step output. */
  maybe: boolean;
  /** Its matrix is built at run time, so there may be more jobs like this one. */
  open: boolean;
  /** Set when the job lives in another repository, so we cannot see inside it. */
  external: boolean;
}

export interface Repo {
  workflows: Workflow[];
  /** Workflows from other repositories that these ones call, with `path` as it is written in `uses:`. */
  called?: Workflow[];
  errors: { path: string; message: string }[];
}

const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseWorkflow(path: string, text: string): Workflow {
  const doc = parse(text, { logLevel: 'silent' }) as unknown;
  if (!isDict(doc) || !isDict(doc.jobs)) throw new Error('no jobs found');
  const jobs = Object.fromEntries(Object.entries(doc.jobs).filter((e): e is [string, Dict] => isDict(e[1])));
  return {
    path,
    name: typeof doc.name === 'string' ? doc.name : path,
    text,
    // YAML 1.1 parsers read a bare `on` as true, so accept that spelling too.
    on: doc.on ?? doc.true,
    jobs,
    concurrency: doc.concurrency,
  };
}

/** Read workflow files. One that cannot be read is reported, and the others still count. */
export function parseRepo(files: { path: string; text: string }[]): Repo {
  const repo: Repo = { workflows: [], errors: [] };
  for (const { path, text } of files) {
    try {
      repo.workflows.push(parseWorkflow(path, text));
    } catch (e) {
      repo.errors.push({ path, message: (e as Error).message.split('\n')[0]! });
    }
  }
  return repo;
}

/** A list in the matrix may come from an expression. When it is only known at run time, we have to guess. */
function matrixList(raw: unknown, ctx: Context): { list: unknown[] | undefined; known: boolean } {
  if (raw === undefined || raw === null) return { list: undefined, known: true };
  if (Array.isArray(raw)) return { list: raw, known: true };
  const value = resolve(raw, ctx);
  return {
    list: value instanceof Json && Array.isArray(value.value) ? value.value : undefined,
    known: resolve(raw, ctx, false) !== UNKNOWN,
  };
}

/** GitHub does not care about upper and lower case in the names of matrix values. */
const nameIn = (o: Dict, name: string): string | undefined =>
  name in o ? name : Object.keys(o).find((k) => k.toLowerCase() === name.toLowerCase());

/** Expand `strategy.matrix` the way GitHub does. Returns one entry of matrix values per job. */
export function expandMatrix(raw: unknown, ctx: Context): Dict[] {
  return readMatrix(raw, ctx).combos;
}

function readMatrix(raw: unknown, ctx: Context): { combos: Dict[]; known: boolean } {
  if (typeof raw === 'string') {
    const value = resolve(raw, ctx);
    const known = resolve(raw, ctx, false) !== UNKNOWN;
    return value instanceof Json && isDict(value.value) ? { ...readMatrix(value.value, ctx), known } : { combos: [{}], known };
  }
  if (!isDict(raw)) return { combos: [{}], known: true };
  const { include: rawInclude, exclude: rawExclude, ...axes } = raw;
  const include = matrixList(rawInclude, ctx);
  const exclude = matrixList(rawExclude, ctx);
  let known = include.known && exclude.known;
  let combos: Dict[] = [{}];
  let hasAxis = false;
  for (const [key, values] of Object.entries(axes)) {
    const axis = matrixList(values, ctx);
    known &&= axis.known;
    // An axis built at run time has an unknown length, so count it once.
    const options = axis.list ?? [resolve(values, ctx)];
    if (options.length === 0) continue;
    hasAxis = true;
    combos = combos.flatMap((c) => options.map((o) => ({ ...c, [key]: o })));
  }
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const has = (c: Dict, k: string, v: unknown): boolean => same(c[nameIn(c, k) ?? k], v);
  for (const x of (exclude.list ?? []).filter(isDict)) {
    combos = combos.filter((c) => !Object.entries(x).every(([k, v]) => has(c, k, v)));
  }
  const extra: Dict[] = [];
  const original = hasAxis ? combos.map((c) => ({ ...c })) : [];
  for (const inc of (include.list ?? []).filter(isDict)) {
    let merged = false;
    original.forEach((o, i) => {
      if (!Object.entries(inc).every(([k, v]) => nameIn(o, k) === undefined || has(o, k, v))) return;
      for (const [k, v] of Object.entries(inc)) combos[i]![nameIn(combos[i]!, k) ?? k] = v;
      merged = true;
    });
    if (!merged) extra.push({ ...inc });
  }
  combos = hasAxis ? [...combos, ...extra] : extra.length ? extra : [{}];
  return { combos: combos.slice(0, 256), known };
}

function flatten(prefix: string, value: unknown, into: Context): void {
  if (isDict(value)) for (const [k, v] of Object.entries(value)) flatten(`${prefix}.${k.toLowerCase()}`, v, into);
  else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') into[prefix] = value;
}

/** Values that are different for every push. */
const PER_PUSH = ['github.run_id', 'github.run_number', 'github.sha', 'github.event.after', 'github.event.pull_request.head.sha'];

/**
 * A new push only stops the old run when both share a concurrency group and cancelling is on.
 * To find out, work out the group's name for two different pushes and see if it stays the same.
 */
export function cancelsOldRuns(concurrency: unknown, ctx: Context): boolean {
  if (!isDict(concurrency) || resolve(concurrency['cancel-in-progress'], ctx) !== true) return false;
  const nameFor = (push: string): Value =>
    resolve(concurrency.group, { ...ctx, ...Object.fromEntries(PER_PUSH.map((k) => [k, push])) });
  const [first, second] = [nameFor('1'), nameFor('2')];
  if (first === UNKNOWN) return !PER_PUSH.some((k) => String(concurrency.group).includes(k));
  return first === second;
}

export interface ExpandOptions {
  repository?: string;
  publicRepo?: boolean;
  /** The pull request comes from a fork, and not from a branch of the repository itself. */
  fork?: boolean;
}

function contextFor(event: EventName, s: PushScenario, o: ExpandOptions): Context {
  const onPr = event === 'pull_request';
  const onDefault = event === 'pull_request_target' || event === 'workflow_run';
  const branch = onDefault ? s.defaultBranch : s.branch;
  const ctx: Context = {
    'github.workflow': 'workflow',
    'github.event_name': event,
    'github.ref': onPr ? 'refs/pull/1/merge' : s.tag !== undefined && !onDefault ? `refs/tags/${s.tag}` : `refs/heads/${branch}`,
    'github.ref_name': onPr ? '1/merge' : s.tag !== undefined && !onDefault ? s.tag : branch,
    'github.ref_type': s.tag !== undefined && !onDefault ? 'tag' : 'branch',
    'github.event.repository.default_branch': s.defaultBranch,
    'github.event.repository.private': !o.publicRepo,
    'github.event.repository.fork': false,
    'github.event.workflow_run.conclusion': 'success',
    'github.event.workflow_run.head_branch': s.branch,
    'github.event.deleted': false,
    'github.actor': YOU,
    'github.triggering_actor': YOU,
    'github.event.sender.login': YOU,
    'github.event.sender.type': 'User',
  };
  if (event === 'pull_request' || event === 'pull_request_target') {
    Object.assign(ctx, {
      'github.event.action': 'synchronize',
      'github.head_ref': s.branch,
      'github.base_ref': s.defaultBranch,
      'github.event.pull_request.number': 1,
      'github.event.number': 1,
      'github.event.pull_request.merged': false,
      'github.event.pull_request.draft': false,
      'github.event.pull_request.state': 'open',
      'github.event.pull_request.user.login': YOU,
      'github.event.pull_request.user.type': 'User',
      'github.event.pull_request.head.repo.fork': Boolean(o.fork),
      'github.event.pull_request.labels.*.name': '',
      'github.event.pull_request.head.ref': s.branch,
      'github.event.pull_request.base.ref': s.defaultBranch,
    });
  } else Object.assign(ctx, { 'github.head_ref': '', 'github.base_ref': '' });
  if (o.repository) {
    ctx['github.repository'] = o.repository;
    ctx['github.repository_owner'] = o.repository.split('/')[0]!;
    ctx['github.event.repository.full_name'] = o.repository;
    if (ctx['github.event.action'] === 'synchronize') {
      ctx['github.event.pull_request.head.repo.full_name'] = o.fork ? `${YOU}/fork` : o.repository;
      ctx['github.event.pull_request.base.repo.full_name'] = o.repository;
    }
  }
  return ctx;
}

/** A whole matrix reference can name a list or runner map that the scalar expression context leaves out. */
function matrixRunner(raw: unknown, combo: Dict): unknown {
  if (typeof raw !== 'string') return raw;
  const path = /^\s*\$\{\{\s*matrix((?:\.[\w-]+|\['[^']+'\])+)\s*\}\}\s*$/i.exec(raw)?.[1];
  if (!path) return raw;
  let value: unknown = combo;
  for (const part of path.matchAll(/\.([\w-]+)|\['([^']+)'\]/g)) {
    if (!isDict(value)) return raw;
    const name = (part[1] ?? part[2]!).toLowerCase();
    const key = Object.keys(value).find((k) => k.toLowerCase() === name);
    if (key === undefined) return raw;
    value = value[key];
  }
  const labels = isDict(value) ? (value.labels ?? value.group) : value;
  if (Array.isArray(labels) && labels.length && labels.every((label) => typeof label === 'string')) return value;
  return isDict(value) && typeof labels === 'string' ? value : raw;
}

function runnerLabels(raw: unknown, ctx: Context): string[] {
  const labels = isDict(raw) ? (raw.labels ?? raw.group) : raw;
  return (Array.isArray(labels) ? labels : [labels]).map((l) => {
    const v = resolve(l, ctx);
    return v === UNKNOWN || v === null ? String(l) : String(v);
  });
}

/** Where `uses:` points: a path in this repository, or "owner/repo/.github/workflows/x.yml@ref" for another one. */
export function calledPath(from: string, uses: string): string {
  const local = /^[.$]\/(\.github\/workflows\/[^@]+)$/.exec(uses)?.[1];
  if (!local) return uses;
  // Inside a workflow from another repository, "./" means that repository, at the same commit.
  const [, owner = '', ref = ''] = /^([^@]+?\/)\.github\/workflows\/[^@]+(@.+)$/.exec(from) ?? [];
  return `${owner}${local}${ref}`;
}

/** The ids a job lists in `needs:`. */
export const needsOf = (job: Dict): string[] => (Array.isArray(job.needs) ? job.needs : job.needs ? [job.needs] : []).map(String);

/** A status function in `if:` lets a job run after a job it needs failed or was skipped. GitHub reads them in any case, and with spaces before the bracket. */
export const runsAfterFailure = (job: Dict): boolean => /(always|cancelled|failure)\s*\(/i.test(String(job.if ?? ''));

type State = 'runs' | 'maybe' | 'skipped';
interface JobState {
  state: State;
  /** The least sure state of any job above it. */
  above: State;
  ctx: Context;
}
const worse = (a: State, b: State): State => (a === 'skipped' || b === 'skipped' ? 'skipped' : a === 'maybe' || b === 'maybe' ? 'maybe' : 'runs');

/**
 * Work out which jobs run. GitHub skips a job when any job above it was skipped, not only the
 * jobs it names, unless a status function in its own if: says otherwise.
 */
function jobStates(wf: Workflow, ctx: Context): Map<string, JobState> {
  const out = new Map<string, JobState>();
  const visit = (id: string): JobState => {
    const done = out.get(id);
    if (done) return done;
    const job = wf.jobs[id];
    if (!job) return { state: 'runs', above: 'runs', ctx };
    out.set(id, { state: 'runs', above: 'runs', ctx }); // Two jobs that need each other must not loop forever.
    const own: Context = { ...ctx };
    let above: State = 'runs';
    for (const n of needsOf(job)) {
      const need = visit(n);
      if (need.state !== 'maybe') own[`needs.${n.toLowerCase()}.result`] = need.state === 'skipped' ? 'skipped' : 'success';
      above = worse(above, worse(need.state, need.above));
    }
    const waits = !runsAfterFailure(job);
    const met = condition(job.if, own);
    const state: State =
      met === false || (waits && above === 'skipped') ? 'skipped' : met === UNKNOWN || (waits && above === 'maybe') ? 'maybe' : 'runs';
    const result = { state, above, ctx: own };
    out.set(id, result);
    return result;
  };
  for (const id of Object.keys(wf.jobs)) visit(id);
  return out;
}

interface Caller {
  path: string;
  names: string[];
  cancelled: boolean;
  maybe: boolean;
  open: boolean;
}

function expandJobs(wf: Workflow, event: EventName, ctx: Context, repo: Repo, caller: Caller): JobRun[] {
  const wfCancelled = caller.cancelled || cancelsOldRuns(wf.concurrency, ctx);
  const states = jobStates(wf, ctx);
  const out: JobRun[] = [];

  for (const [jobId, job] of Object.entries(wf.jobs)) {
    const { state, ctx: own } = states.get(jobId)!;
    if (state === 'skipped') continue;
    const maybe = caller.maybe || state === 'maybe';
    const matrix = readMatrix(isDict(job.strategy) ? job.strategy.matrix : undefined, own);
    const open = caller.open || !matrix.known;
    for (const combo of matrix.combos) {
      const jobCtx: Context = { ...own };
      flatten('matrix', combo, jobCtx);
      if (condition(job.if, jobCtx) === false) continue;
      const stopped = wfCancelled || cancelsOldRuns(job.concurrency, jobCtx);
      const names = [...caller.names, typeof job.name === 'string' ? job.name : jobId];
      const common = { workflow: wf.path, startedBy: caller.path, jobId, fullName: names.join(' / '), event, cancelledByNewerPush: stopped, maybe, open };

      if (typeof job.uses === 'string') {
        const path = calledPath(wf.path, job.uses);
        const target = [...repo.workflows, ...(repo.called ?? [])].find((w) => w.path === path);
        if (target && names.length < 10) {
          const inner: Context = { ...jobCtx };
          const inputs = normaliseOn(target.on).workflow_call?.inputs;
          if (isDict(inputs)) for (const [k, v] of Object.entries(inputs)) if (isDict(v)) inner[`inputs.${k.toLowerCase()}`] = resolve(v.default, inner);
          if (isDict(job.with)) for (const [k, v] of Object.entries(job.with)) inner[`inputs.${k.toLowerCase()}`] = resolve(v, jobCtx);
          out.push(...expandJobs(target, event, inner, repo, { path: caller.path, names, cancelled: stopped, maybe, open }));
        } else {
          const runner = { ...priceRunner(['ubuntu-latest']), label: job.uses, guessed: true };
          out.push({ ...common, runner, timeout: runner.defaultTimeout, timeoutSet: false, external: true });
        }
        continue;
      }

      const runner = priceRunner(runnerLabels(matrixRunner(job['runs-on'], combo), jobCtx));
      const limit = resolve(job['timeout-minutes'], jobCtx);
      const minutes = typeof limit === 'number' ? limit : typeof limit === 'string' && limit ? Number(limit) : NaN;
      const timeoutSet = Number.isFinite(minutes);
      const timeout = !timeoutSet ? runner.defaultTimeout : runner.selfHosted ? minutes : Math.min(minutes, runner.defaultTimeout);
      out.push({ ...common, runner, timeout, timeoutSet, external: false });
    }
  }
  return out;
}

/** Every job that one push starts, including workflows that start when another one ends. */
export function jobsForPush(repo: Repo, scenario: PushScenario, options: ExpandOptions = {}): JobRun[] {
  const out: JobRun[] = [];
  const started = new Set<string>();
  const queue: { wf: Workflow; event: EventName }[] = [];
  for (const wf of repo.workflows) for (const event of eventsFor(wf.on, scenario)) queue.push({ wf, event });

  for (let next = queue.shift(); next; next = queue.shift()) {
    const { wf, event } = next;
    const jobs = expandJobs(wf, event, contextFor(event, scenario, options), repo, { path: wf.path, names: [], cancelled: false, maybe: false, open: false });
    out.push(...jobs);
    if (jobs.length === 0 || started.has(wf.name)) continue;
    started.add(wf.name);
    for (const follower of repo.workflows) {
      const on = normaliseOn(follower.on).workflow_run;
      if (!on || !Array.isArray(on.workflows) || !on.workflows.includes(wf.name)) continue;
      if (!branchAllows(on, scenario.branch)) continue;
      queue.push({ wf: follower, event: 'workflow_run' });
    }
  }
  return out;
}
