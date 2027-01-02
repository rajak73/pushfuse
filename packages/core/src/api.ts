import { type Attribution, type Evidence, type EvidenceKind, MAX_EVIDENCE, parseAgentId, parseAttribution } from './attribution.ts';

/**
 * What the action and a PushFuse server say to each other, version 1. Both sides check every body against these
 * types, so a server and an action of different versions fail with a clear message instead of guessing.
 * Fields that a side does not know are left out, so that either side can add one without breaking the other.
 */

export const DECISIONS_PATH = '/v1/decisions';
export const releasePath = (reservation: string): string => `/v1/reservations/${encodeURIComponent(reservation)}/release`;

/**
 * The audience the action asks GitHub to put in its OIDC token, and the one the server accepts: the server's
 * origin. A token made for one server is then no good at another.
 */
export const audienceFor = (serverUrl: string): string => new URL(serverUrl).origin;

/** allow and warn let the build go on, block and require-approval stop it. */
export const VERDICTS = ['allow', 'warn', 'block', 'require-approval'] as const;
export type Verdict = (typeof VERDICTS)[number];

export const SCOPES = ['org', 'repository', 'branch', 'agent'] as const;
export type Scope = (typeof SCOPES)[number];
export const PERIODS = ['hour', 'day', 'month'] as const;
export type Period = (typeof PERIODS)[number];
/** What a budget does when a run would pass it. */
export const ON_EXCEED = ['warn', 'block'] as const;
export type OnExceed = (typeof ON_EXCEED)[number];

/**
 * The evidence a run may send of the agent it is for: what the event tells the action of the pull request and the
 * commits, which the run's token does not say. The accounts that started the run and the branch come from GitHub
 * alone, so the server takes no other kind from a run.
 */
export const RUN_EVIDENCE: readonly EvidenceKind[] = ['pull-request-author', 'commit-author', 'co-author'];

/** A piece of evidence as a run sends it. The server works out again what it shows. */
export type SentEvidence = Pick<Evidence, 'kind' | 'value'>;

/**
 * The body of POST /v1/decisions. The server takes the repository, branch, commit, event and actor from the
 * caller's OIDC token and never from here, so the body holds only what a token cannot say.
 */
export interface DecisionRequest {
  /**
   * What the caller expects the run to cost, in millionths of a dollar. The server holds the larger of this and
   * what recent runs of the same workflow cost, so a low guess cannot get a run past a budget.
   */
  estimateUsdMicros?: number;
  /**
   * At most MAX_EVIDENCE pieces. Pieces of a kind not in RUN_EVIDENCE are left out, as a newer caller may send them.
   * A caller that sends the list, even an empty one, reads agent budgets. To one that does not, such as an action
   * older than agent budgets, the server leaves them out of `budgets`, though they apply to its runs all the same.
   */
  evidence?: SentEvidence[];
}

/** One budget that applied to a decision, as it stands after it. */
export interface BudgetUse {
  id: string;
  scope: Scope;
  period: Period;
  onExceed: OnExceed;
  /** Start of the window the run counts in, in UTC. Windows are calendar hours, days and months. */
  windowStart: string;
  usedUsdMicros: number;
  limitUsdMicros: number | null;
  pushes: number;
  limitPushes: number | null;
  /**
   * Set for an agent budget, and only for one: the agent whose window this is, as parseAgentId gives it. That is the
   * budget's own agent, or for a budget of each agent, one of the agents the run counts for.
   */
  agent?: string;
}

/** What the run holds of its budgets until its jobs finish, when the measured cost takes its place. */
export interface Reservation {
  id: string;
  usdMicros: number;
  expiresAt: string;
}

export interface DecisionResponse {
  /** Stored, so the decision can be explained again later. */
  id: string;
  verdict: Verdict;
  /** The budget that decided, as "budget:<id>", or null when every budget held. */
  rule: string | null;
  /** One or two sentences for the people reading the log. */
  explanation: string;
  /** Null when the run was stopped, or when no budget applies. */
  reservation: Reservation | null;
  budgets: BudgetUse[];
  /** The agent the server counts the run for, and all that shows it. Left out by a server that does not say. */
  attribution?: Attribution;
}

/** An error, as application/problem+json (RFC 9457). */
export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
}

/** A body that does not have the shape of this version. `message` names the field. */
export class ContractError extends Error {}

type Check<T> = (value: unknown, at: string) => T;

function fail(at: string, want: string): never {
  throw new ContractError(`${at} should be ${want}`);
}

const record: Check<Record<string, unknown>> = (v, at) =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : fail(at, 'an object');
const text: Check<string> = (v, at) => (typeof v === 'string' && v !== '' ? v : fail(at, 'a string that is not empty'));
const time: Check<string> = (v, at) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : fail(at, 'a date and time'));
const count: Check<number> = (v, at) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : fail(at, 'a whole number, 0 or more'));
const nullable = <T>(check: Check<T>): Check<T | null> => (v, at) => (v === null ? null : check(v, at));
const oneOf = <T extends string>(values: readonly T[]): Check<T> => (v, at) =>
  values.includes(v as T) ? (v as T) : fail(at, values.map((x) => `"${x}"`).join(', ').replace(/, ([^,]*)$/, ' or $1'));
/** An agent as parseAgentId gives it, and so only lower case letters, digits and . _ - [ ]. */
const agentId: Check<string> = (v, at) => (typeof v === 'string' && parseAgentId(v) === v ? v : fail(at, "an agent's id"));

/** Micro-dollars are whole numbers, so amounts add up exactly. 2^53 of them is about nine billion dollars. */
export const micros = count;

function sentEvidence(v: unknown): SentEvidence[] {
  if (!Array.isArray(v) || v.length > MAX_EVIDENCE) fail('evidence', `a list of at most ${MAX_EVIDENCE}`);
  const pieces = v.map((item, i) => {
    const o = record(item, `evidence[${i}]`);
    return { kind: text(o.kind, `evidence[${i}].kind`), value: text(o.value, `evidence[${i}].value`) };
  });
  return pieces.filter((p): p is SentEvidence => (RUN_EVIDENCE as readonly string[]).includes(p.kind));
}

export function parseDecisionRequest(body: unknown): DecisionRequest {
  const o = record(body ?? {}, 'the body');
  return {
    ...(o.estimateUsdMicros === undefined ? {} : { estimateUsdMicros: micros(o.estimateUsdMicros, 'estimateUsdMicros') }),
    ...(o.evidence === undefined ? {} : { evidence: sentEvidence(o.evidence) }),
  };
}

function budgetUse(v: unknown, at: string): BudgetUse {
  const o = record(v, at);
  const scope = oneOf(SCOPES)(o.scope, `${at}.scope`);
  return {
    id: text(o.id, `${at}.id`),
    scope,
    period: oneOf(PERIODS)(o.period, `${at}.period`),
    onExceed: oneOf(ON_EXCEED)(o.onExceed, `${at}.onExceed`),
    windowStart: time(o.windowStart, `${at}.windowStart`),
    usedUsdMicros: micros(o.usedUsdMicros, `${at}.usedUsdMicros`),
    limitUsdMicros: nullable(micros)(o.limitUsdMicros, `${at}.limitUsdMicros`),
    pushes: count(o.pushes, `${at}.pushes`),
    limitPushes: nullable(count)(o.limitPushes, `${at}.limitPushes`),
    ...(scope === 'agent' ? { agent: agentId(o.agent, `${at}.agent`) } : {}),
  };
}

function reservation(v: unknown, at: string): Reservation {
  const o = record(v, at);
  return { id: text(o.id, `${at}.id`), usdMicros: micros(o.usdMicros, `${at}.usdMicros`), expiresAt: time(o.expiresAt, `${at}.expiresAt`) };
}

export function parseDecisionResponse(body: unknown): DecisionResponse {
  const o = record(body, 'the answer');
  if (!Array.isArray(o.budgets)) fail('budgets', 'a list');
  return {
    id: text(o.id, 'id'),
    verdict: oneOf(VERDICTS)(o.verdict, 'verdict'),
    rule: nullable(text)(o.rule, 'rule'),
    explanation: text(o.explanation, 'explanation'),
    reservation: nullable(reservation)(o.reservation, 'reservation'),
    budgets: (o.budgets as unknown[]).map((b, i) => budgetUse(b, `budgets[${i}]`)),
    ...(o.attribution === undefined ? {} : { attribution: parseAttribution(o.attribution) ?? fail('attribution', 'an object with a list of evidence') }),
  };
}

/** The problem in an error body, or undefined when the body is not one. */
export function parseProblem(body: unknown): Problem | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const { type, title, status, detail } = body as Record<string, unknown>;
  if (typeof type !== 'string' || typeof title !== 'string' || !Number.isInteger(status)) return undefined;
  return { type, title, status: status as number, ...(typeof detail === 'string' ? { detail } : {}) };
}
