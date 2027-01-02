import { appendFileSync, readFileSync } from 'node:fs';
import { type Attribution, UNKNOWN, attributeFacts, describe } from '@pushfuse/core/attribution';
import { usd } from '@pushfuse/core/money';
import { sourceNote } from '@pushfuse/core/sources';
import { CONFIG_FILE, type Config, ConfigError, DEFAULTS, parseConfig } from './config.ts';
import { DEFAULT_FAILURE_POLICY, type Decision, FAILURE_POLICIES, type FailurePolicy, decide, stricter, stricterDecision } from './decision.ts';
import { DEFAULT_JOB_REQUESTS, type Gap, type GateResult, gate } from './gate.ts';
import { GitHub, GitHubError } from './github.ts';
import { OVERRIDE_HOURS, checkOverride } from './override.ts';
import { type ServerAnswer, askServer, badServerUrl, serverDecision, serverTable } from './server.ts';

interface EventCommit {
  message?: string;
  author?: { email?: string } | null;
}

interface Event {
  number?: number;
  repository?: { private?: boolean; default_branch?: string };
  pull_request?: { number: number; user?: { login: string } | null; head: { sha: string; ref: string; repo: { full_name: string } | null } };
  /** A push's commits, at most 20 of them, and the newest. */
  commits?: EventCommit[];
  head_commit?: EventCommit | null;
}

/** What one check uses. Every field but the label can come from an input of the same name. */
interface Settings {
  limits: Config['limits'];
  maxJobRequests: number;
  failurePolicy: FailurePolicy;
  overrideLabel: string;
}

const DEFAULT_LABEL = 'pushfuse-override';
const env = process.env;
const input = (name: string): string => (env[`INPUT_${name.toUpperCase()}`] ?? '').trim();
const escape = (s: string): string => s.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

function number(name: string): number | undefined {
  const raw = input(name);
  if (!raw) return undefined;
  const n = Number(raw);
  if (!(n >= 0)) throw new ConfigError(`${name} should be a number, 0 or more`);
  return n;
}

/** The inputs as given. Limits left empty take the value in .pushfuse.yml. */
type Inputs = Omit<Settings, 'limits'> & { limits: Partial<Config['limits']> };

/** Read before any request, so that a typo fails even when GitHub does not answer. */
function readInputs(): Inputs {
  const maxJobRequests = number('max-job-requests') ?? DEFAULT_JOB_REQUESTS;
  if (!Number.isSafeInteger(maxJobRequests)) throw new ConfigError('max-job-requests should be a whole number, 0 or more');
  const policy = input('failure-policy') || DEFAULT_FAILURE_POLICY;
  if (!(FAILURE_POLICIES as readonly string[]).includes(policy)) {
    throw new ConfigError(`failure-policy should be "open", "auto" or "closed", not "${policy}"`);
  }
  return {
    limits: { pushesPerHour: number('pushes-per-hour'), usdPerBranchPerDay: number('usd-per-branch-per-day'), usdPerDay: number('usd-per-day') },
    maxJobRequests,
    failurePolicy: policy as FailurePolicy,
    overrideLabel: input('override-label'),
  };
}

/**
 * The PushFuse server to ask, or "" for none. It needs no guard against a branch's inputs: the server can only
 * make the decision stricter, and a branch that leaves it out could as well leave out the step.
 */
function readServerUrl(): string {
  const url = input('server-url');
  const bad = url ? badServerUrl(url) : undefined;
  if (bad) throw new ConfigError(bad);
  return url;
}

/**
 * The tightest settings that agree with both: lower limits, more job reads, the stricter policy, and no label
 * but the default one. A label of any other name could be one that maintainers add for another reason.
 */
function tightest(a: Settings, b: Settings): Settings {
  return {
    limits: {
      pushesPerHour: Math.min(a.limits.pushesPerHour, b.limits.pushesPerHour),
      usdPerBranchPerDay: Math.min(a.limits.usdPerBranchPerDay, b.limits.usdPerBranchPerDay),
      usdPerDay: Math.min(a.limits.usdPerDay, b.limits.usdPerDay),
    },
    maxJobRequests: Math.max(a.maxJobRequests, b.maxJobRequests),
    failurePolicy: stricter(a.failurePolicy, b.failurePolicy),
    overrideLabel: stricterLabel(a.overrideLabel, b.overrideLabel),
  };
}

/** No label is stricter than any. Two different names leave only the default one. */
function stricterLabel(a: string, b: string): string {
  if (a === '' || b === '') return '';
  return a === b ? a : DEFAULT_LABEL;
}

/** The inputs whose value differs, by the names people write in the workflow. */
function changed(a: Settings, b: Settings): string[] {
  const out: string[] = [];
  if (a.limits.pushesPerHour !== b.limits.pushesPerHour) out.push('pushes-per-hour');
  if (a.limits.usdPerBranchPerDay !== b.limits.usdPerBranchPerDay) out.push('usd-per-branch-per-day');
  if (a.limits.usdPerDay !== b.limits.usdPerDay) out.push('usd-per-day');
  if (a.maxJobRequests !== b.maxJobRequests) out.push('max-job-requests');
  if (a.failurePolicy !== b.failurePolicy) out.push('failure-policy');
  if (a.overrideLabel !== b.overrideLabel) out.push('override-label');
  return out;
}

/**
 * True when this run uses the default branch's own workflows, so the inputs were written there: on the default
 * branch itself, and when the .github folder of the commit whose workflow runs is the default branch's.
 * When GitHub cannot say, the answer is no, which only keeps inputs from loosening anything.
 */
async function runsDefaultWorkflows(gh: GitHub, defaultBranch: string | undefined, pr: boolean): Promise<boolean> {
  if (!pr && defaultBranch && env.GITHUB_REF === `refs/heads/${defaultBranch}`) return true;
  const sha = env.GITHUB_WORKFLOW_SHA || env.GITHUB_SHA;
  if (!sha) return false;
  try {
    const [here, there] = await Promise.all([gh.folderId('.github', sha), gh.folderId('.github')]);
    return here !== '' && here === there;
  } catch {
    return false;
  }
}

const definedOnly = <T extends object>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

/**
 * The settings this run checks with. The inputs count as given when they loosen nothing that the default branch
 * sets, or when the run uses the default branch's workflows. Otherwise they may only tighten, and the ones that
 * would have loosened something are named.
 */
async function settle(gh: GitHub, config: Config, wanted: Inputs, defaultBranch: string | undefined, pr: boolean): Promise<{ settings: Settings; notUsed: string[] }> {
  const guarded: Settings = { limits: config.limits, maxJobRequests: DEFAULT_JOB_REQUESTS, failurePolicy: DEFAULT_FAILURE_POLICY, overrideLabel: DEFAULT_LABEL };
  const asked: Settings = { ...wanted, limits: { ...config.limits, ...definedOnly(wanted.limits) } };
  const safe = tightest(asked, guarded);
  const looser = changed(asked, safe);
  // Two requests, made only when an input asks for more than the default branch allows.
  if (looser.length === 0 || (await runsDefaultWorkflows(gh, defaultBranch, pr))) return { settings: asked, notUsed: [] };
  return { settings: safe, notUsed: looser };
}

/**
 * Which agent this run is for, from what GitHub tells the job: who started the run and this attempt, who opened the
 * pull request, the branch, and the commits of a push. The runner's environment is not an agent's shell, so it is not read.
 */
function runAgent(event: Event): Attribution {
  const pr = event.pull_request;
  const commits = [...(event.commits ?? []), ...(event.head_commit ? [event.head_commit] : [])];
  return attributeFacts({
    actor: env.GITHUB_ACTOR,
    triggeringActor: env.GITHUB_TRIGGERING_ACTOR,
    pullRequestAuthor: pr?.user?.login,
    branch: pr ? pr.head.ref : env.GITHUB_REF_TYPE === 'branch' ? env.GITHUB_REF_NAME : undefined,
    commits: commits.map((c) => ({ authorEmail: c.author?.email, message: c.message })),
  });
}

/** Text that Markdown shows as it is, whatever a branch name holds. */
const markdown = (s: string): string => s.replace(/[\\`*_[\]<>|~]/g, '\\$&');

/** Standard runners are free in public repositories, but larger and unknown ones are not. */
const showsDollars = (result: GateResult, publicRepo: boolean): boolean => !publicRepo || result.usage.repoUsd > 0;

function table(result: GateResult, publicRepo: boolean): string {
  const { usage, limits } = result;
  const cap = (n: number, format: (n: number) => string = String): string => (Number.isFinite(n) ? format(n) : 'none');
  const rows = [
    '| | Used | Limit |',
    '|---|---:|---:|',
    `| Pushes to this branch in an hour | ${usage.branchPushesLastHour} | ${cap(limits.pushesPerHour)} |`,
  ];
  if (showsDollars(result, publicRepo)) {
    rows.push(
      `| This branch in 24 hours | ${usd(usage.branchUsd)} | ${cap(limits.usdPerBranchPerDay, usd)} |`,
      `| The repository in 24 hours | ${usd(usage.repoUsd)} | ${usd(limits.usdPerDay)} |`,
    );
  }
  return rows.join('\n');
}

function title({ verdict, code }: Decision): string {
  if (code === 'settings') return 'pushfuse settings';
  if (code === 'over-limit') return 'Fuse blown';
  if (code === 'budget-warning') return 'Over a budget that warns';
  if (verdict === 'block') return 'Stopped: pushfuse could not check';
  return verdict === 'warn' ? 'Fuse not fully checked' : 'Fuse holds';
}

/** The line for the log, which GitHub also shows on the run as an annotation. */
function annotation({ verdict, code, message }: Decision, label: string): string {
  const text = escape(message);
  if (code === 'settings') return `::error title=pushfuse settings::${text}`;
  if (code === 'over-limit') return `::error title=Fuse blown::${text}`;
  if (verdict === 'block') return `::error title=pushfuse could not check::${text}`;
  if (code === 'budget-warning') return `::warning title=pushfuse budget::${text}`;
  if (verdict === 'warn') return `::warning title=pushfuse could not check::${text}`;
  if (code === 'override') return `::warning title=pushfuse::${escape(`${message} The "${label}" label stops counting ${OVERRIDE_HOURS} hours after it was added.`)}`;
  return 'Fuse holds.';
}

/** What the server said and counted, less what the decision and the agent above already say. */
function serverPart(server: ServerAnswer, decision: Decision, agent: Attribution | undefined): string[] {
  if ('gap' in server) {
    const { detail } = server.gap;
    return decision.message.startsWith(detail) ? [] : [`It could not be asked. ${/[.!?]$/.test(detail) ? detail : `${detail}.`}`];
  }
  const { explanation, budgets, attribution } = server.answer;
  const parts = decision.message.includes(explanation) ? [] : [explanation];
  // The server reads the accounts from GitHub itself, so on a re-run it can know less than the job does.
  if (attribution && (!agent || describe(attribution) !== describe(agent))) parts.push(`**Agent, as the server counts it:** ${markdown(describe(attribution))}`);
  if (budgets.length) parts.push(serverTable(budgets));
  return parts;
}

/** Write the summary, the outputs and the log line, and fail the step when the build must stop. */
function report(decision: Decision, result: GateResult | undefined, publicRepo: boolean, notes: string[], label: string, server?: ServerAnswer, agent?: Attribution): void {
  const { verdict, code, message } = decision;
  const parts = [`### ${title(decision)}`];
  if (code !== 'within-limits') parts.push(message);
  if (agent) parts.push(`**Agent:** ${markdown(describe(agent))}`);
  if (result) parts.push(table(result, publicRepo));
  if (result && showsDollars(result, publicRepo)) parts.push(sourceNote('measured'));
  if (result?.partial && result.partial !== result.gap?.detail) parts.push(result.partial);
  const said = server ? serverPart(server, decision, agent) : [];
  if (said.length) parts.push('#### PushFuse server', ...said);
  parts.push(...notes);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${parts.join('\n\n')}\n`);
  // blown and partial come first, as they always have.
  const partial = !result || !!result.partial || (server !== undefined && 'gap' in server);
  const agentOutputs = `agent=${agent?.agent ?? UNKNOWN}\nagent-confidence=${agent?.confidence ?? 'unknown'}\n`;
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `blown=${code === 'over-limit'}\npartial=${partial}\ndecision=${verdict}\nreason=${code}\n${agentOutputs}`);
  console.log(annotation(decision, label));
  if (verdict === 'block' || verdict === 'require-approval') process.exitCode = 1;
}

/** A failure to read what every answer needs. A run list the token cannot see is a missing permission. */
function failureGap(error: unknown): Gap {
  if (!(error instanceof GitHubError)) return { kind: 'unavailable', detail: `pushfuse failed: ${(error as Error).message}` };
  const kind = error.kind === 'not-found' ? 'forbidden' : error.kind;
  const need = kind === 'forbidden' ? ' The job needs "actions: read", "contents: read" and "pull-requests: read".' : '';
  return { kind, detail: `${error.message}${need}`, retryAt: error.retryAt };
}

async function main(): Promise<void> {
  const wanted = readInputs();
  const serverUrl = readServerUrl();
  // Until the inputs are known to come from the default branch, they may only make the check stricter.
  let policy = stricter(wanted.failurePolicy, DEFAULT_FAILURE_POLICY);
  let label = wanted.overrideLabel === '' ? '' : DEFAULT_LABEL;
  let publicRepo = false;
  let tokenless = false;
  let result: GateResult | undefined;
  let decision: Decision;
  let agent: Attribution | undefined;
  const notes: string[] = [];
  try {
    const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH!, 'utf8')) as Event;
    agent = runAgent(event);
    const pr = event.pull_request;
    const defaultBranch = event.repository?.default_branch;
    publicRepo = event.repository?.private === false;
    const slug = env.GITHUB_REPOSITORY!;
    const gh = new GitHub(slug, input('token'));
    // pull_request_target runs in the base repository, so it gets a token when the job asks for one.
    tokenless = (!!pr && env.GITHUB_EVENT_NAME !== 'pull_request_target' && pr.head.repo?.full_name !== slug) || env.GITHUB_ACTOR === 'dependabot[bot]';

    // Read the limits from the default branch, so a branch cannot raise its own.
    const file = await gh.file(CONFIG_FILE);
    const config = file === undefined ? DEFAULTS : parseConfig(file);
    const { settings, notUsed } = await settle(gh, config, wanted, defaultBranch, !!pr);
    if (notUsed.length) {
      const note = `This run does not use the default branch's workflows, so inputs may only tighten what it sets. Not used: ${notUsed.join(', ')}.`;
      console.log(`::notice title=pushfuse::${escape(note)}`);
      notes.push(note);
    }
    policy = settings.failurePolicy;
    label = settings.overrideLabel;

    result = await gate(gh, {
      branch: pr?.head.ref ?? env.GITHUB_REF_NAME!,
      // The fork of a pull request can be gone. Its runs then have no repository either, so match those.
      headRepository: pr ? (pr.head.repo?.full_name ?? '') : slug,
      sha: pr?.head.sha ?? env.GITHUB_SHA!,
      limits: settings.limits,
      maxJobRequests: settings.maxJobRequests,
      // A pull request can come from a branch called "main" in a fork, and that one gets the full limits.
      defaultBranch: pr ? undefined : defaultBranch,
      publicRepo,
      override: pr && settings.overrideLabel ? () => checkOverride(gh, pr.number, settings.overrideLabel) : undefined,
    });
    if (result.guessed.length) {
      notes.push(`Priced as a guess: ${result.guessed.join(', ')}. GitHub's price list does not have these labels, so they cost what the smallest paid runner does, in public repositories too.`);
    }
    decision = decide({ ...result, canOverride: !!pr && !!label }, policy);
    // A gap decides over the label, so say that the label was accepted too.
    if (result.lifted && decision.code !== 'override') notes.push(`The branch limits were lifted: ${result.override?.note}`);
  } catch (e) {
    if (e instanceof ConfigError) throw e;
    decision = decide({ gap: failureGap(e), canOverride: false }, policy);
  }
  // A run that stops here holds nothing on the server. One that may go on asks it, and the stricter answer counts.
  let server: ServerAnswer | undefined;
  if (serverUrl && (decision.verdict === 'allow' || decision.verdict === 'warn')) {
    server = await askServer({ serverUrl, env, tokenless, agent });
    decision = stricterDecision(decision, 'answer' in server ? serverDecision(server.answer) : decide({ gap: server.gap, canOverride: false }, policy));
  }
  report(decision, result, publicRepo, notes, label, server, agent);
}

try {
  await main();
} catch (e) {
  // Something the person wrote is wrong, so no check ran. Stop and say what, because a silent limit is no limit.
  if (e instanceof ConfigError) report({ verdict: 'block', code: 'settings', message: e.message }, undefined, false, [], '');
  else {
    // Only writing the result can fail here. Say so, and leave the build to the policy that was asked for.
    console.log(`::error title=pushfuse failed::${escape((e as Error).message)}`);
    if (input('failure-policy') === 'closed') process.exitCode = 1;
  }
}
