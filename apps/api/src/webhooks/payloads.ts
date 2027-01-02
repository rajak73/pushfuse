/**
 * The parts of GitHub's webhook payloads the server reads, checked as they are read. A payload without a field the
 * server needs is a PayloadError, which no retry can fix, so the delivery fails at once.
 */

export class PayloadError extends Error {}

export interface Account {
  id: bigint;
  login: string;
  organization: boolean;
}

export interface RepositoryInfo {
  id: bigint;
  fullName: string;
  private: boolean;
  /** Only payloads that carry the whole repository have it. */
  defaultBranch?: string;
  owner?: Account;
}

export interface InstallationInfo {
  id: bigint;
  account: Account;
  permissions: Record<string, string>;
  suspendedAt: Date | null;
}

export interface RunInfo {
  id: bigint;
  attempt: number;
  workflowPath: string;
  event: string;
  headBranch: string | null;
  headRepository: string | null;
  headSha: string;
  actor: string | null;
  triggeringActor: string | null;
  status: string;
  conclusion: string | null;
  startedAt: Date | null;
  updatedAt: Date;
}

export interface JobInfo {
  id: bigint;
  runId: bigint;
  runAttempt: number;
  name: string;
  labels: string[];
  runnerGroup: string | null;
  status: string;
  conclusion: string | null;
  startedAt: string | null;
  completedAt: string | null;
  headBranch: string | null;
}

type Fields = Record<string, unknown>;

function fail(at: string, want: string): never {
  throw new PayloadError(`${at} should be ${want}`);
}

const object = (v: unknown, at: string): Fields => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Fields) : fail(at, 'an object'));
const id = (v: unknown, at: string): bigint => (Number.isSafeInteger(v) && (v as number) > 0 ? BigInt(v as number) : fail(at, 'a GitHub id'));
const text = (v: unknown, at: string): string => (typeof v === 'string' && v !== '' ? v : fail(at, 'a string'));
const maybeText = (v: unknown, at: string): string | null => (v === null || v === undefined ? null : text(v, at));
const flag = (v: unknown, at: string): boolean => (typeof v === 'boolean' ? v : fail(at, 'true or false'));
const whole = (v: unknown, at: string): number => (Number.isSafeInteger(v) && (v as number) > 0 ? (v as number) : fail(at, 'a whole number'));
const time = (v: unknown, at: string): string => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : fail(at, 'a date and time'));
const maybeTime = (v: unknown, at: string): string | null => (v === null || v === undefined ? null : time(v, at));
const date = (v: string | null): Date | null => (v === null ? null : new Date(v));
const login = (v: unknown, at: string): string | null => (v === null || v === undefined ? null : text(object(v, at).login, `${at}.login`));

export const payloadObject = (v: unknown): Fields => object(v, 'the payload');

export function account(v: unknown, at: string): Account {
  const o = object(v, at);
  return { id: id(o.id, `${at}.id`), login: text(o.login, `${at}.login`), organization: o.type === 'Organization' };
}

export function repository(v: unknown, at: string): RepositoryInfo {
  const o = object(v, at);
  return {
    id: id(o.id, `${at}.id`),
    fullName: text(o.full_name, `${at}.full_name`),
    private: flag(o.private, `${at}.private`),
    ...(typeof o.default_branch === 'string' ? { defaultBranch: o.default_branch } : {}),
    ...(o.owner === undefined ? {} : { owner: account(o.owner, `${at}.owner`) }),
  };
}

export function installation(v: unknown, at: string): InstallationInfo {
  const o = object(v, at);
  const permissions = Object.fromEntries(Object.entries(object(o.permissions ?? {}, `${at}.permissions`)).filter(([, level]) => typeof level === 'string')) as Record<string, string>;
  return { id: id(o.id, `${at}.id`), account: account(o.account, `${at}.account`), permissions, suspendedAt: date(maybeTime(o.suspended_at, `${at}.suspended_at`)) };
}

/** The installation id that workflow events carry. */
export const installationId = (payload: Fields): bigint => id(object(payload.installation, 'installation').id, 'installation.id');

export const repositories = (v: unknown, at: string): RepositoryInfo[] =>
  v === undefined || v === null ? [] : Array.isArray(v) ? v.map((r, i) => repository(r, `${at}[${i}]`)) : fail(at, 'a list');

export function run(v: unknown): RunInfo {
  const o = object(v, 'workflow_run');
  return {
    id: id(o.id, 'workflow_run.id'),
    attempt: whole(o.run_attempt ?? 1, 'workflow_run.run_attempt'),
    workflowPath: text(o.path, 'workflow_run.path').split('@')[0]!,
    event: text(o.event, 'workflow_run.event'),
    headBranch: maybeText(o.head_branch, 'workflow_run.head_branch'),
    headRepository: o.head_repository === null || o.head_repository === undefined ? null : text(object(o.head_repository, 'workflow_run.head_repository').full_name, 'workflow_run.head_repository.full_name'),
    headSha: text(o.head_sha, 'workflow_run.head_sha'),
    actor: login(o.actor, 'workflow_run.actor'),
    triggeringActor: login(o.triggering_actor, 'workflow_run.triggering_actor'),
    status: text(o.status, 'workflow_run.status'),
    conclusion: maybeText(o.conclusion, 'workflow_run.conclusion'),
    startedAt: date(maybeTime(o.run_started_at, 'workflow_run.run_started_at')),
    updatedAt: new Date(time(o.updated_at, 'workflow_run.updated_at')),
  };
}

export function job(v: unknown): JobInfo {
  const o = object(v, 'workflow_job');
  const labels = Array.isArray(o.labels) ? o.labels.map((l, i) => text(l, `workflow_job.labels[${i}]`)) : fail('workflow_job.labels', 'a list');
  return {
    id: id(o.id, 'workflow_job.id'),
    runId: id(o.run_id, 'workflow_job.run_id'),
    runAttempt: whole(o.run_attempt ?? 1, 'workflow_job.run_attempt'),
    name: text(o.name, 'workflow_job.name'),
    labels,
    runnerGroup: maybeText(o.runner_group_name, 'workflow_job.runner_group_name'),
    status: text(o.status, 'workflow_job.status'),
    conclusion: maybeText(o.conclusion, 'workflow_job.conclusion'),
    startedAt: maybeTime(o.started_at, 'workflow_job.started_at'),
    completedAt: maybeTime(o.completed_at, 'workflow_job.completed_at'),
    headBranch: maybeText(o.head_branch, 'workflow_job.head_branch'),
  };
}
