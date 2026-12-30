import { readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { parse } from 'yaml';
import { type Context, UNKNOWN, type Value, condition, resolve } from './expr.ts';
import { type Runner, priceRunner } from './pricing.ts';
import { type EventName, type PushScenario, eventsFor, matchesFilter, normaliseOn } from './triggers.ts';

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
  /** Its `if:` depends on something only known at run time, such as a step output. */
  maybe: boolean;
  /** Set when the job lives in another repository, so we cannot see inside it. */
  external: boolean;
}

export interface Repo {
  workflows: Workflow[];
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

export function loadRepo(root: string): Repo {
  const dir = join(root, '.github', 'workflows');
  const repo: Repo = { workflows: [], errors: [] };
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => /\.ya?ml$/.test(n)).sort();
  } catch {
    return repo;
  }
  for (const name of names) {
    const path = `.github/workflows/${name}`;
    try {
      repo.workflows.push(parseWorkflow(path, readFileSync(join(dir, name), 'utf8')));
    } catch (e) {
      repo.errors.push({ path, message: (e as Error).message.split('\n')[0]! });
    }
  }
  return repo;
}

/** Expand `strategy.matrix` the way GitHub does. Returns one entry of matrix values per job. */
export function expandMatrix(raw: unknown, ctx: Context): Dict[] {
  if (!isDict(raw)) return [{}];
  const { include, exclude, ...axes } = raw;
  let combos: Dict[] = [{}];
  let hasAxis = false;
  for (const [key, values] of Object.entries(axes)) {
    // An axis built at run time has an unknown length, so count it once.
    const options = Array.isArray(values) ? values : [resolve(values, ctx)];
    if (options.length === 0) continue;
    hasAxis = true;
    combos = combos.flatMap((c) => options.map((o) => ({ ...c, [key]: o as unknown })));
  }
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  if (Array.isArray(exclude)) {
    combos = combos.filter(
      (c) => !exclude.some((x) => isDict(x) && Object.entries(x).every(([k, v]) => same(c[k], v))),
    );
  }
  if (Array.isArray(include)) {
    const extra: Dict[] = [];
    const original = hasAxis ? combos.map((c) => ({ ...c })) : [];
    for (const inc of include.filter(isDict)) {
      let merged = false;
      original.forEach((o, i) => {
        if (Object.entries(inc).every(([k, v]) => !(k in o) || same(o[k], v))) {
          Object.assign(combos[i]!, inc);
          merged = true;
        }
      });
      if (!merged) extra.push({ ...inc });
    }
    combos = hasAxis ? [...combos, ...extra] : extra.length ? extra : [{}];
  }
  return combos.slice(0, 256);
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
  };
  if (event === 'pull_request' || event === 'pull_request_target') {
    Object.assign(ctx, {
      'github.event.action': 'synchronize',
      'github.head_ref': s.branch,
      'github.base_ref': s.defaultBranch,
      'github.event.pull_request.number': 1,
      'github.event.number': 1,
      'github.event.pull_request.merged': false,
      'github.event.pull_request.labels.*.name': '',
      'github.event.pull_request.head.ref': s.branch,
      'github.event.pull_request.base.ref': s.defaultBranch,
    });
  } else Object.assign(ctx, { 'github.head_ref': '', 'github.base_ref': '' });
  if (o.repository) {
    ctx['github.repository'] = o.repository;
    ctx['github.repository_owner'] = o.repository.split('/')[0]!;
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

function expandJobs(wf: Workflow, event: EventName, ctx: Context, repo: Repo, cancelled: boolean, maybeCaller: boolean, parents: { path: string; names: string[] }): JobRun[] {
  const wfCancelled = cancelled || cancelsOldRuns(wf.concurrency, ctx);
  const skipped = new Set<string>();
  const out: JobRun[] = [];

  for (let changed = true; changed; ) {
    changed = false;
    for (const [id, job] of Object.entries(wf.jobs)) {
      if (skipped.has(id)) continue;
      const needs = (Array.isArray(job.needs) ? job.needs : job.needs ? [job.needs] : []).map(String);
      const survivesSkip = /always\(|cancelled\(|failure\(/.test(String(job.if ?? ''));
      if (condition(job.if, ctx) === false || (!survivesSkip && needs.some((n) => skipped.has(n)))) {
        skipped.add(id);
        changed = true;
      }
    }
  }

  for (const [jobId, job] of Object.entries(wf.jobs)) {
    if (skipped.has(jobId)) continue;
    const strategy = isDict(job.strategy) ? job.strategy : {};
    for (const combo of expandMatrix(strategy.matrix, ctx)) {
      const jobCtx: Context = { ...ctx };
      flatten('matrix', combo, jobCtx);
      const stopped = wfCancelled || cancelsOldRuns(job.concurrency, jobCtx);
      const names = [...parents.names, typeof job.name === 'string' ? job.name : jobId];
      const maybe = maybeCaller || condition(job.if, jobCtx) === UNKNOWN;
      if (condition(job.if, jobCtx) === false) continue;
      const common = { workflow: wf.path, startedBy: parents.path, jobId, fullName: names.join(' / '), event, cancelledByNewerPush: stopped, maybe };

      if (typeof job.uses === 'string') {
        const local = /^[.$]\/(\.github\/workflows\/[^@]+)$/.exec(job.uses)?.[1];
        const target = local && repo.workflows.find((w) => w.path === posix.normalize(local));
        if (target && names.length < 10) {
          const inner: Context = { ...jobCtx };
          const inputs = normaliseOn(target.on).workflow_call?.inputs;
          if (isDict(inputs)) for (const [k, v] of Object.entries(inputs)) if (isDict(v)) flatten(`inputs.${k.toLowerCase()}`, v.default, inner);
          if (isDict(job.with)) for (const [k, v] of Object.entries(job.with)) inner[`inputs.${k.toLowerCase()}`] = resolve(v, jobCtx);
          out.push(...expandJobs(target, event, inner, repo, stopped, maybe, { path: parents.path, names }));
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
    const jobs = expandJobs(wf, event, contextFor(event, scenario, options), repo, false, false, { path: wf.path, names: [] });
    out.push(...jobs);
    if (jobs.length === 0 || started.has(wf.name)) continue;
    started.add(wf.name);
    for (const follower of repo.workflows) {
      const on = normaliseOn(follower.on).workflow_run;
      if (!on || !Array.isArray(on.workflows) || !on.workflows.includes(wf.name)) continue;
      if (Array.isArray(on.branches) && !matchesFilter(on.branches.map(String), scenario.branch)) continue;
      queue.push({ wf: follower, event: 'workflow_run' });
    }
  }
  return out;
}
