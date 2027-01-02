import { ON_EXCEED, type OnExceed, PERIODS, type Period, SCOPES, type Scope } from '@pushfuse/core/api';
import { UNKNOWN, parseAgentId } from '@pushfuse/core/attribution';
import { toMicros } from '@pushfuse/core/money';
import type { Db } from '../db.ts';
import { windowStart } from './windows.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A budget that cannot be made or found as asked. The message says why. */
export class BudgetError extends Error {}

export interface NewBudget {
  /** The GitHub login of the account that installed the App. */
  account: string;
  scope: Scope;
  /** owner/name: for a repository or branch budget, and for an agent budget of one repository. */
  repository?: string;
  /**
   * For an agent budget, the agent it counts: a known agent by its id or login, any GitHub App by its login, or
   * "unknown" for the runs whose agent cannot be named. Without one it counts each agent on its own.
   */
  agent?: string;
  period: Period;
  onExceed: OnExceed;
  /** In dollars. */
  limitUsd?: number;
  limitPushes?: number;
}

export interface BudgetSummary {
  id: string;
  scope: Scope;
  /** The account or the repository the budget is for, and for an agent budget its agent: "claude in acme/app". */
  target: string;
  /** For an agent budget, the agent it counts, or null when it counts each agent on its own. Null for the others. */
  agent: string | null;
  period: Period;
  onExceed: OnExceed;
  limitUsdMicros: bigint | null;
  limitPushes: number | null;
  disabled: boolean;
  /** What the current window holds. Null for the budgets that count each branch or each agent on its own. */
  usedUsdMicros: bigint | null;
  pushes: number | null;
}

function oneOf<T extends string>(values: readonly T[], value: string, what: string): T {
  if (!values.includes(value as T)) throw new BudgetError(`${what} should be one of ${values.join(', ')}, not "${value}".`);
  return value as T;
}

export const parseScope = (value: string): Scope => oneOf(SCOPES, value, 'The scope');
export const parsePeriod = (value: string): Period => oneOf(PERIODS, value, 'The period');
export const parseOnExceed = (value: string): OnExceed => oneOf(ON_EXCEED, value, 'What to do on exceeding it');

/** The account by its login, which GitHub compares without case. */
async function orgOf(db: Db, account: string): Promise<{ id: string; login: string }> {
  const orgs = await db.org.findMany({ where: { login: { equals: account, mode: 'insensitive' } }, select: { id: true, login: true } });
  if (orgs.length === 0) throw new BudgetError(`No account called ${account} has installed the App.`);
  if (orgs.length > 1) throw new BudgetError(`More than one account has been called ${account}. Wait for a webhook of the current one to rename the other.`);
  return orgs[0]!;
}

export async function addBudget(db: Db, spec: NewBudget): Promise<BudgetSummary> {
  const org = await orgOf(db, spec.account);
  if (spec.limitUsd === undefined && spec.limitPushes === undefined) throw new BudgetError('A budget needs a limit in dollars, in pushes, or both.');
  if (spec.limitUsd !== undefined && !(Number.isFinite(spec.limitUsd) && spec.limitUsd >= 0)) throw new BudgetError('The dollar limit should be a number, 0 or more.');
  if (spec.limitPushes !== undefined && !(Number.isSafeInteger(spec.limitPushes) && spec.limitPushes >= 0)) throw new BudgetError('The push limit should be a whole number, 0 or more.');

  let agent: string | null = null;
  if (spec.agent !== undefined) {
    if (spec.scope !== 'agent') throw new BudgetError('Only an agent budget names an agent.');
    agent = parseAgentId(spec.agent) ?? null;
    if (agent === null) throw new BudgetError(`"${spec.agent}" is not an agent: name one such as claude or copilot, a GitHub App by its login, or unknown.`);
  }
  let repositoryId: string | null = null;
  if (spec.scope === 'org') {
    if (spec.repository) throw new BudgetError('An org budget counts every repository, so it names none.');
  } else if (spec.scope !== 'agent' || spec.repository) {
    if (!spec.repository) throw new BudgetError(`A ${spec.scope} budget names its repository, as owner/name.`);
    const repo = await db.repository.findFirst({
      where: { orgId: org.id, fullName: { equals: spec.repository, mode: 'insensitive' }, removedAt: null },
      select: { id: true },
    });
    if (!repo) throw new BudgetError(`The App of ${org.login} cannot see ${spec.repository}.`);
    repositoryId = repo.id;
  }
  const { id } = await db.budget.create({
    data: {
      orgId: org.id,
      repositoryId,
      scope: spec.scope,
      agent,
      period: spec.period,
      onExceed: spec.onExceed,
      limitUsdMicros: spec.limitUsd === undefined ? null : BigInt(toMicros(spec.limitUsd)),
      limitPushes: spec.limitPushes ?? null,
    },
    select: { id: true },
  });
  const [summary] = (await listBudgets(db, org.login)).filter((b) => b.id === id);
  return summary!;
}

/** The account's budgets, oldest first, with what their current windows hold. */
export async function listBudgets(db: Db, account: string, now = new Date()): Promise<BudgetSummary[]> {
  const org = await orgOf(db, account);
  const budgets = await db.budget.findMany({
    where: { orgId: org.id },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: { repository: { select: { fullName: true } }, windows: { where: { branch: '', agent: '' }, orderBy: { windowStart: 'desc' }, take: 1 } },
  });
  return budgets.map((b) => {
    const current = b.windows[0]?.windowStart.getTime() === windowStart(b.period, now).getTime() ? b.windows[0] : undefined;
    const counted = b.scope !== 'branch' && !(b.scope === 'agent' && b.agent === null);
    const place = b.repository?.fullName ?? org.login;
    const whose = b.agent === null ? 'each agent' : b.agent === UNKNOWN ? 'unknown agents' : b.agent;
    return {
      id: b.id,
      scope: b.scope,
      target: b.scope === 'agent' ? `${whose} in ${place}` : place,
      agent: b.agent,
      period: b.period,
      onExceed: b.onExceed,
      limitUsdMicros: b.limitUsdMicros,
      limitPushes: b.limitPushes,
      disabled: b.disabledAt !== null,
      usedUsdMicros: counted ? (current?.usedUsdMicros ?? 0n) : null,
      pushes: counted ? (current?.pushes ?? 0) : null,
    };
  });
}

/** Stop a budget from applying. Its windows stay, so that the decisions it made can still be explained. */
export async function disableBudget(db: Db, account: string, id: string): Promise<void> {
  const org = await orgOf(db, account);
  if (!UUID.test(id)) throw new BudgetError(`${org.login} has no budget ${id}.`);
  const { count } = await db.budget.updateMany({ where: { id, orgId: org.id, disabledAt: null }, data: { disabledAt: new Date() } });
  if (count === 0 && !(await db.budget.findFirst({ where: { id, orgId: org.id }, select: { id: true } }))) {
    throw new BudgetError(`${org.login} has no budget ${id}.`);
  }
}
