import { setTimeout as sleep } from 'node:timers/promises';
import {
  type BudgetUse,
  ContractError,
  DECISIONS_PATH,
  type DecisionRequest,
  type DecisionResponse,
  RUN_EVIDENCE,
  audienceFor,
  parseDecisionResponse,
  parseProblem,
} from '@pushfuse/core/api';
import { type Attribution, UNKNOWN } from '@pushfuse/core/attribution';
import { fromMicros, usd } from '@pushfuse/core/money';
import type { Decision } from './decision.ts';
import type { Gap } from './gate.ts';

/**
 * Asking a PushFuse server, when the workflow names one with server-url. The server holds budgets that span the
 * whole account, so it can stop a run that this repository's own history would let through. It can only make
 * the decision stricter: the action asks it only when the run may go on, and takes the stricter of the answers.
 */

/** How long each request may take. A decision that fails is asked for once more. */
export const SERVER_TIMEOUT_MS = 10_000;
const RETRY_AFTER_MS = 1000;

/** The server's answer, or why there is none. */
export type ServerAnswer = { answer: DecisionResponse } | { gap: Gap };

export interface Asking {
  serverUrl: string;
  env: NodeJS.ProcessEnv;
  /**
   * GitHub gives no OIDC token to a pull_request run from a fork, and may give none to Dependabot's. Their authors
   * cannot change that, so a missing token there is an outage of the check, not a missing permission.
   */
  tokenless: boolean;
  /** What the action found of the agent the run is for, unless the event could not be read. */
  agent?: Attribution;
}

/**
 * The body the action sends: of what it found, the evidence the server may take from a run. The list is sent even
 * when it is empty, as it tells the server that this action reads agent budgets.
 */
export const decisionRequest = (agent: Attribution | undefined): DecisionRequest => ({
  evidence: (agent?.evidence ?? []).filter((e) => RUN_EVIDENCE.includes(e.kind)).map(({ kind, value }) => ({ kind, value })),
});

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** Why the input cannot be a server's address, or undefined when it can. The run's token goes there, so TLS. */
export function badServerUrl(raw: string): string | undefined {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return `server-url should be an address such as https://pushfuse.example.com, not "${raw}"`;
  }
  if (url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname))) return undefined;
  return "server-url should start with https://, because the run's OIDC token is sent to it";
}

/** No answer, and why. */
class Unanswered extends Error {
  readonly gap: Gap;
  constructor(gap: Gap) {
    super(gap.detail);
    this.gap = gap;
  }
}

const unanswered = (kind: Gap['kind'], detail: string, retryAt?: number): Unanswered =>
  new Unanswered({ kind, detail, ...(retryAt === undefined ? {} : { retryAt }) });

/** What went wrong with a request that got no answer, for people. */
function failure(error: unknown): string {
  if (error instanceof DOMException && error.name === 'TimeoutError') return `no answer in ${SERVER_TIMEOUT_MS / 1000} seconds`;
  const cause = (error as { cause?: { code?: unknown } }).cause;
  return typeof cause?.code === 'string' ? cause.code : (error as Error).message;
}

/** Ask the server whether this run may go on. Never throws: whatever keeps it from an answer is a gap. */
export async function askServer({ serverUrl, env, tokenless, agent }: Asking): Promise<ServerAnswer> {
  try {
    const token = await oidcToken(audienceFor(serverUrl), env, tokenless);
    return { answer: await decisionFor(serverUrl, token, env, JSON.stringify(decisionRequest(agent))) };
  } catch (error) {
    if (error instanceof Unanswered) return { gap: error.gap };
    return { gap: { kind: 'unavailable', detail: `pushfuse could not ask the PushFuse server: ${(error as Error).message}` } };
  }
}

/** The job's OIDC token, made for this server alone. */
async function oidcToken(audience: string, env: NodeJS.ProcessEnv, tokenless: boolean): Promise<string> {
  const requestUrl = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const requestToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!requestUrl || !requestToken) {
    if (tokenless) throw unanswered('unavailable', 'GitHub gives this run no OIDC token, as it gives none to pull requests from forks, so the PushFuse server could not be asked');
    throw unanswered('forbidden', 'The job needs the permission "id-token: write" to ask the PushFuse server');
  }
  const url = new URL(requestUrl);
  url.searchParams.set('audience', audience);
  let res: Response;
  try {
    res = await fetch(url, { headers: { authorization: `Bearer ${requestToken}`, accept: 'application/json' }, signal: AbortSignal.timeout(SERVER_TIMEOUT_MS) });
  } catch (error) {
    throw unanswered('unavailable', `GitHub could not give an OIDC token: ${failure(error)}`);
  }
  const value = res.ok ? ((await res.json().catch(() => undefined)) as { value?: unknown } | undefined)?.value : undefined;
  if (typeof value !== 'string' || value === '') throw unanswered('unavailable', `GitHub could not give an OIDC token: it answered ${res.status}`);
  // Keep it out of the log, as GitHub's own toolkit does.
  console.log(`::add-mask::${value}`);
  return value;
}

/** POST /v1/decisions, once more when it got no answer or the server failed. The key makes that safe. */
async function decisionFor(serverUrl: string, token: string, env: NodeJS.ProcessEnv, body: string): Promise<DecisionResponse> {
  if (!env.GITHUB_RUN_ID) throw unanswered('unavailable', 'GITHUB_RUN_ID is not set, so the PushFuse server could not be asked');
  const url = new URL(`${serverUrl.replace(/\/+$/, '')}${DECISIONS_PATH}`);
  const headers = {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    accept: 'application/json',
    // One answer per run attempt, however often it is asked.
    'idempotency-key': `gha-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT || '1'}`,
  };
  for (let attempt = 1; ; attempt++) {
    const last = attempt === 2;
    let res: Response;
    try {
      res = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(SERVER_TIMEOUT_MS) });
    } catch (error) {
      if (last) throw unanswered('unavailable', `The PushFuse server did not answer: ${failure(error)}`);
      await sleep(RETRY_AFTER_MS);
      continue;
    }
    if (res.status >= 500 && !last) {
      await res.body?.cancel();
      await sleep(RETRY_AFTER_MS);
      continue;
    }
    return answerOf(res);
  }
}

/** A Retry-After of whole seconds, as a time. */
function retryAt(res: Response): number | undefined {
  const seconds = res.headers.get('retry-after');
  return seconds !== null && /^\d+$/.test(seconds.trim()) ? Date.now() + Number(seconds) * 1000 : undefined;
}

async function answerOf(res: Response): Promise<DecisionResponse> {
  const body: unknown = await res.json().catch(() => undefined);
  if (res.ok) {
    try {
      return parseDecisionResponse(body);
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      throw unanswered('unavailable', `The PushFuse server's answer does not fit version 1 of the decisions API: ${error.message}`);
    }
  }
  const detail = parseProblem(body)?.detail?.slice(0, 300);
  const said = detail ? `: ${detail}` : '';
  if (res.status === 401 || res.status === 403) throw unanswered('forbidden', `The PushFuse server refused this run with ${res.status}${said}`);
  if (res.status === 429) throw unanswered('rate-limited', `The PushFuse server takes no more requests for now${said}`, retryAt(res));
  throw unanswered('unavailable', `The PushFuse server answered ${res.status}${said}`);
}

/** What the server's answer means for the build. */
export function serverDecision({ verdict, explanation }: DecisionResponse): Decision {
  if (verdict === 'block' || verdict === 'require-approval') return { verdict, code: 'over-limit', message: `The PushFuse server stopped this run. ${explanation}` };
  if (verdict === 'warn') return { verdict, code: 'budget-warning', message: explanation };
  return { verdict, code: 'within-limits', message: explanation };
}

/** Text that Markdown shows as it is, whatever a branch name holds. */
export const markdown = (s: string): string => s.replace(/[\\`*_[\]<>|~]/g, '\\$&');

const SCOPES: Record<Exclude<BudgetUse['scope'], 'agent'>, string> = { org: 'The account', repository: 'This repository', branch: 'This branch' };

/** Which budget a row is: "This branch", or for an agent budget its agent's window, "Agent claude". */
function scopeOf(b: BudgetUse): string {
  if (b.scope !== 'agent') return SCOPES[b.scope];
  return b.agent === UNKNOWN ? 'Unknown agents' : `Agent ${markdown(b.agent!)}`;
}
const PERIODS: Record<BudgetUse['period'], string> = { hour: 'this hour', day: 'today', month: 'this month' };
const pushes = (n: number): string => `${n} ${n === 1 ? 'push' : 'pushes'}`;

/** What a budget counts, in what it limits: dollars, pushes or both. */
function amounts(b: BudgetUse, dollars: number, count: number): string {
  const parts = [];
  if (b.limitUsdMicros !== null) parts.push(usd(fromMicros(dollars)));
  if (b.limitPushes !== null) parts.push(pushes(count));
  return parts.join(', ');
}

/** The budgets the server counted this run in, as they stand with it. */
export function serverTable(budgets: BudgetUse[]): string {
  const rows = ['| PushFuse budget, in UTC | Used or held | Limit | When over |', '|---|---:|---:|---|'];
  for (const b of budgets) {
    const limit = amounts(b, b.limitUsdMicros ?? 0, b.limitPushes ?? 0);
    rows.push(`| ${scopeOf(b)} ${PERIODS[b.period]} | ${amounts(b, b.usedUsdMicros, b.pushes)} | ${limit} | ${b.onExceed === 'block' ? 'stops the build' : 'warns'} |`);
  }
  return rows.join('\n');
}
