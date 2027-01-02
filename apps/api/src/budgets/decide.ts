import { createHash, randomUUID } from 'node:crypto';
import type { BudgetUse, DecisionResponse } from '@pushfuse/core/api';
import { fromMicros, usd } from '@pushfuse/core/money';
import type { RunIdentity } from '../auth/oidc.ts';
import { type Db, REQUEST_TRANSACTION, type Tx, retrying } from '../db.ts';
import type { Budget } from '../generated/prisma/client.ts';
import { HttpProblem } from '../problem.ts';
import { periodAdjective, windowStart } from './windows.ts';

/** How long a run holds its budgets before it counts as finished at its estimate. GitHub stops a hosted job at 6 hours. */
export const HOLD_MS = 6 * 60 * 60 * 1000;
/** How many finished runs of the same workflow the server averages to estimate the next one. */
export const HISTORY_RUNS = 20;

/** The repository that asks, as the server knows it, and the run as its token describes it. */
export interface Asker {
  orgId: string;
  repositoryId: string;
  defaultBranch: string | null;
  run: RunIdentity;
}

export interface DecisionInput {
  /** The Idempotency-Key header. */
  key: string;
  estimateUsdMicros: number | undefined;
  now: Date;
}

export interface Decided {
  response: DecisionResponse;
  /** True when the key or the run attempt asked before, and this is the answer given then. */
  replayed: boolean;
}

/** A budget's counter in the window the run falls in. */
interface Counter {
  budget: Budget;
  branch: string;
  windowStart: Date;
  windowId?: string;
  usedUsdMicros: bigint;
  pushes: number;
  /** Whether this run's push is the one the window counts for. */
  countsPush: boolean;
}

/**
 * Decide whether a run may go on, and if it may, hold what it is expected to cost in every budget that applies,
 * all in one transaction. Each budget that blocks is passed only by a conditional UPDATE of its window, so when
 * many runs ask at once, the ones that fit get through and the rest are refused: a limit is never passed.
 */
export const decide = (db: Db, asker: Asker, input: DecisionInput): Promise<Decided> =>
  retrying(() => db.$transaction((tx) => decideIn(tx, asker, input), REQUEST_TRANSACTION));

async function decideIn(tx: Tx, asker: Asker, input: DecisionInput): Promise<Decided> {
  const { run } = asker;
  // What the push limits count: every workflow and re-run of one push counts once.
  const push = `${run.repositoryId}:${run.branch ?? run.ref}:${run.sha}`;
  // Requests with the same key, or from the same run attempt, wait for each other here, so the later one finds the
  // earlier one's answer. Runs of the same push wait for each other, and for a release of one, so that exactly one
  // of them counts the push. The locks are taken in this order by every transaction, so none waits in a circle.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('key:' || ${asker.repositoryId}::text || ':' || ${input.key}::text, 0))`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('run:' || ${asker.repositoryId}::text || ':' || ${String(run.runId)}::text || ':' || ${run.runAttempt}::int, 0))`;
  await lockPush(tx, push);
  const byKey = await tx.decision.findUnique({
    where: { repositoryId_idempotencyKey: { repositoryId: asker.repositoryId, idempotencyKey: input.key } },
    select: { githubRunId: true, runAttempt: true, response: true },
  });
  if (byKey && (byKey.githubRunId !== run.runId || byKey.runAttempt !== run.runAttempt)) {
    throw new HttpProblem(422, 'Unprocessable Content', 'This Idempotency-Key was used by another run of this repository. Use one key per run attempt.');
  }
  // A run attempt gets one answer and one reservation, so that its cost is held and settled once.
  const earlier =
    byKey ??
    (await tx.decision.findUnique({
      where: { repositoryId_githubRunId_runAttempt: { repositoryId: asker.repositoryId, githubRunId: run.runId, runAttempt: run.runAttempt } },
      select: { response: true },
    }));
  if (earlier) return { response: earlier.response as unknown as DecisionResponse, replayed: true };

  const budgets = await applicableBudgets(tx, asker);
  const history = await historyEstimate(tx, asker.repositoryId, run.workflowPath);
  const asked = BigInt(input.estimateUsdMicros ?? 0);
  // A low estimate from the caller cannot get a run past a budget: the larger of the two is held.
  const amount = asked > history ? asked : history;

  const counters: Counter[] = [];
  let stop: Budget | undefined;
  await tx.$executeRawUnsafe('SAVEPOINT reserve');
  for (const budget of budgets) {
    const counter: Counter = {
      budget,
      branch: budget.scope === 'branch' ? run.branch! : '',
      windowStart: windowStart(budget.period, input.now),
      usedUsdMicros: 0n,
      pushes: 0,
      countsPush: false,
    };
    counter.windowId = await windowFor(tx, asker.orgId, counter);
    counter.countsPush = (await tx.$executeRaw`
      INSERT INTO window_push (org_id, window_id, push) VALUES (${asker.orgId}::uuid, ${counter.windowId}::uuid, ${push})
      ON CONFLICT DO NOTHING`) === 1;
    const pushes = counter.countsPush ? 1 : 0;
    const [after] =
      budget.onExceed === 'block'
        ? await tx.$queryRaw<{ usedUsdMicros: bigint; pushes: number }[]>`
            UPDATE budget_window SET used_usd_micros = used_usd_micros + ${amount}, pushes = pushes + ${pushes}
            WHERE id = ${counter.windowId}::uuid
              AND (${budget.limitUsdMicros}::bigint IS NULL OR used_usd_micros + ${amount} <= ${budget.limitUsdMicros}::bigint)
              AND (${budget.limitPushes}::int IS NULL OR pushes + ${pushes} <= ${budget.limitPushes}::int)
            RETURNING used_usd_micros AS "usedUsdMicros", pushes`
        : await tx.$queryRaw<{ usedUsdMicros: bigint; pushes: number }[]>`
            UPDATE budget_window SET used_usd_micros = used_usd_micros + ${amount}, pushes = pushes + ${pushes}
            WHERE id = ${counter.windowId}::uuid
            RETURNING used_usd_micros AS "usedUsdMicros", pushes`;
    if (!after) {
      stop = budget;
      break;
    }
    Object.assign(counter, after);
    counters.push(counter);
  }

  const decisionId = randomUUID();
  // require-approval comes with approvals, in a later phase.
  let verdict: 'allow' | 'warn' | 'block' = 'allow';
  let rule: string | null = null;
  let explanation = budgets.length ? `Every budget holds. This run holds ${money(amount)} in each until its jobs finish.` : `No budget applies to ${run.repository}.`;
  let uses: Counter[] = counters;
  let reservation: DecisionResponse['reservation'] = null;

  if (stop) {
    // Nothing of this run is kept: no dollars, no push, no window it made.
    await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT reserve');
    const stopped = stop.id;
    uses = await currentCounters(tx, budgets, run.branch, input.now);
    verdict = 'block';
    rule = `budget:${stopped}`;
    explanation = blocked(uses.find((c) => c.budget.id === stopped)!, amount, run);
  } else {
    const over = counters.find(passed);
    if (over) {
      verdict = 'warn';
      rule = `budget:${over.budget.id}`;
      explanation = warned(over, run);
    }
    if (budgets.length) reservation = { id: randomUUID(), usdMicros: Number(amount), expiresAt: new Date(input.now.getTime() + HOLD_MS).toISOString() };
  }

  const response: DecisionResponse = { id: decisionId, verdict, rule, explanation, reservation, budgets: uses.map(use) };
  const subject = {
    repository: run.repository,
    ref: run.ref,
    branch: run.branch,
    sha: run.sha,
    event: run.event,
    actor: run.actor,
    workflow: run.workflowPath,
    runId: String(run.runId),
    runAttempt: run.runAttempt,
  };
  await tx.decision.create({
    data: {
      id: decisionId,
      orgId: asker.orgId,
      repositoryId: asker.repositoryId,
      idempotencyKey: input.key,
      githubRunId: run.runId,
      runAttempt: run.runAttempt,
      subject,
      inputsHash: createHash('sha256').update(JSON.stringify({ subject, estimateUsdMicros: input.estimateUsdMicros ?? null })).digest('hex'),
      verdict,
      rule,
      explanation,
      response: response as object,
    },
  });
  if (reservation) {
    await tx.reservation.create({
      data: {
        id: reservation.id,
        orgId: asker.orgId,
        repositoryId: asker.repositoryId,
        decisionId,
        githubRunId: run.runId,
        runAttempt: run.runAttempt,
        usdMicros: amount,
        estimateUsdMicros: amount,
        expiresAt: new Date(reservation.expiresAt),
        windows: {
          create: counters.map((c) => ({ orgId: asker.orgId, windowId: c.windowId!, usdMicros: amount, push, countsPush: c.countsPush })),
        },
      },
    });
  }
  return { response, replayed: false };
}

/** Wait for every other transaction that counts or gives back the same push. */
export async function lockPush(tx: Tx, push: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('push:' || ${push}::text, 0))`;
}

/**
 * The budgets that apply to the run, in id order. Every transaction takes the window rows in this order, so two
 * decisions never wait on each other in a circle.
 */
function applicableBudgets(tx: Tx, { orgId, repositoryId, defaultBranch, run }: Asker): Promise<Budget[]> {
  // A branch budget counts every branch but the default one. When the server does not know the default branch
  // yet, it counts the branch too, because a budget that applies too often is safer than one that is skipped.
  const branchBudgets = run.branch !== null && run.branch !== defaultBranch;
  return tx.budget.findMany({
    where: {
      orgId,
      disabledAt: null,
      OR: [{ scope: 'org' }, { scope: 'repository', repositoryId }, ...(branchBudgets ? [{ scope: 'branch' as const, repositoryId }] : [])],
    },
    orderBy: { id: 'asc' },
  });
}

/** The window's row, made the first time a run falls in it. */
async function windowFor(tx: Tx, orgId: string, c: Counter): Promise<string> {
  await tx.$executeRaw`
    INSERT INTO budget_window (org_id, budget_id, branch, window_start) VALUES (${orgId}::uuid, ${c.budget.id}::uuid, ${c.branch}, ${c.windowStart})
    ON CONFLICT (budget_id, branch, window_start) DO NOTHING`;
  const { id } = await tx.budgetWindow.findUniqueOrThrow({
    where: { budgetId_branch_windowStart: { budgetId: c.budget.id, branch: c.branch, windowStart: c.windowStart } },
    select: { id: true },
  });
  return id;
}

/** The budgets as they stand without this run. */
async function currentCounters(tx: Tx, budgets: Budget[], branch: string | null, now: Date): Promise<Counter[]> {
  const counters = budgets.map((budget) => ({ budget, branch: budget.scope === 'branch' ? branch! : '', windowStart: windowStart(budget.period, now), usedUsdMicros: 0n, pushes: 0, countsPush: false }));
  const rows = await tx.budgetWindow.findMany({ where: { OR: counters.map((c) => ({ budgetId: c.budget.id, branch: c.branch, windowStart: c.windowStart })) } });
  for (const c of counters) {
    const row = rows.find((r) => r.budgetId === c.budget.id && r.branch === c.branch && r.windowStart.getTime() === c.windowStart.getTime());
    if (row) Object.assign(c, { windowId: row.id, usedUsdMicros: row.usedUsdMicros, pushes: row.pushes });
  }
  return counters;
}

/**
 * The average measured cost of the last finished runs of the same workflow in the same repository. A run whose
 * jobs all ran free counts as $0.
 */
async function historyEstimate(tx: Tx, repositoryId: string, workflowPath: string): Promise<bigint> {
  const [row] = await tx.$queryRaw<{ estimate: bigint | null }[]>`
    SELECT ceil(avg(total))::bigint AS estimate FROM (
      SELECT coalesce(sum(c.usd_micros), 0) AS total
      FROM workflow_run r
      LEFT JOIN cost_entry c
        ON c.repository_id = r.repository_id AND c.github_run_id = r.github_run_id AND c.run_attempt = r.run_attempt AND c.source = 'measured'
      WHERE r.repository_id = ${repositoryId}::uuid AND r.workflow_path = ${workflowPath} AND r.status = 'completed'
      GROUP BY r.id
      ORDER BY r.github_updated_at DESC
      LIMIT ${HISTORY_RUNS}
    ) recent`;
  return row?.estimate ?? 0n;
}

const passed = (c: Counter): boolean =>
  (c.budget.limitUsdMicros !== null && c.usedUsdMicros > c.budget.limitUsdMicros) || (c.budget.limitPushes !== null && c.pushes > c.budget.limitPushes);

const money = (micros: bigint): string => usd(fromMicros(Number(micros)));

function describe({ budget, branch }: Counter, run: RunIdentity): string {
  const adjective = periodAdjective(budget.period);
  if (budget.scope === 'org') return `the ${adjective} budget of ${run.owner}`;
  if (budget.scope === 'repository') return `the ${adjective} budget of ${run.repository}`;
  return `the ${adjective} budget of branch ${branch} in ${run.repository}`;
}

function blocked(c: Counter, amount: bigint, run: RunIdentity): string {
  const limit = c.budget.limitUsdMicros;
  if (limit !== null && c.usedUsdMicros + amount > limit) {
    return `This run would pass ${describe(c, run)}: ${money(c.usedUsdMicros)} of ${money(limit)} is used or held, and the run needs ${money(amount)}.`;
  }
  return `This push would pass ${describe(c, run)}: ${c.pushes} of ${c.budget.limitPushes} pushes are used.`;
}

function warned(c: Counter, run: RunIdentity): string {
  const limit = c.budget.limitUsdMicros;
  const figure =
    limit !== null && c.usedUsdMicros > limit ? `${money(c.usedUsdMicros)} of ${money(limit)}` : `${c.pushes} of ${c.budget.limitPushes} pushes`;
  return `This run passes ${describe(c, run)}, which only warns: ${figure} with this run.`;
}

const use = (c: Counter): BudgetUse => ({
  id: c.budget.id,
  scope: c.budget.scope,
  period: c.budget.period,
  onExceed: c.budget.onExceed,
  windowStart: c.windowStart.toISOString(),
  usedUsdMicros: Number(c.usedUsdMicros),
  limitUsdMicros: c.budget.limitUsdMicros === null ? null : Number(c.budget.limitUsdMicros),
  pushes: c.pushes,
  limitPushes: c.budget.limitPushes,
});
