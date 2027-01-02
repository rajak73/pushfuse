import { createHash, randomUUID } from 'node:crypto';
import type { BudgetUse, DecisionResponse, SentEvidence } from '@pushfuse/core/api';
import { type Attribution, UNKNOWN, budgetAgents, describe as describeAgent } from '@pushfuse/core/attribution';
import { fromMicros, usd } from '@pushfuse/core/money';
import { attributeRun, keepAttribution } from '../attribution.ts';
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
  /** What the run sent of the agent it is for, if it sent anything. */
  evidence: SentEvidence[] | undefined;
  now: Date;
}

export interface Decided {
  response: DecisionResponse;
  /** True when the key or the run attempt asked before, and this is the answer given then. */
  replayed: boolean;
}

/** A window that a run counts in: its budget's, and for a budget that counts each branch or each agent on its own, theirs. */
export interface Slot {
  budget: Budget;
  /** The branch, for a branch budget. Empty for the others. */
  branch: string;
  /** The agent, for an agent budget that counts each agent on its own. Empty for the others. */
  agent: string;
  windowStart: Date;
}

/** A budget's counter in the window the run falls in. */
interface Counter extends Slot {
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
  // Requests with the same key, or from the same run attempt, wait for each other here, so the later one finds the
  // earlier one's answer, and settling the run attempt waits for them. Runs of the same push wait for each other, and
  // for a release of one, so that exactly one of them counts the push. The locks are taken in this order by every
  // transaction, so none waits in a circle.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('key:' || ${asker.repositoryId}::text || ':' || ${input.key}::text, 0))`;
  await lockRun(tx, asker.repositoryId, run.runId, run.runAttempt);
  const { branch, push } = await countedAs(tx, asker);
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

  const attribution = await attributeRun(tx, asker, input.evidence ?? []);
  const agents = countedAgents(attribution);
  const budgets = await budgetsFor(tx, asker.orgId, asker.repositoryId, branch, agents);
  const history = await historyEstimate(tx, asker.repositoryId, run.workflowPath);
  const asked = BigInt(input.estimateUsdMicros ?? 0);
  // A low estimate from the caller cannot get a run past a budget: the larger of the two is held.
  const amount = asked > history ? asked : history;
  const slots = slotsOf(budgets, branch, agents, input.now);

  const counters: Counter[] = [];
  let stop: Slot | undefined;
  await tx.$executeRawUnsafe('SAVEPOINT reserve');
  for (const slot of slots) {
    const counter: Counter = { ...slot, usedUsdMicros: 0n, pushes: 0, countsPush: false };
    counter.windowId = await windowFor(tx, asker.orgId, counter);
    counter.countsPush = (await tx.$executeRaw`
      INSERT INTO window_push (org_id, window_id, push) VALUES (${asker.orgId}::uuid, ${counter.windowId}::uuid, ${push})
      ON CONFLICT DO NOTHING`) === 1;
    const pushes = counter.countsPush ? 1 : 0;
    const { budget } = slot;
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
      stop = slot;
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
    uses = await currentCounters(tx, slots);
    verdict = 'block';
    rule = `budget:${stop.budget.id}`;
    explanation = blocked(uses[slots.indexOf(stop)]!, amount, run, attribution);
  } else {
    const over = counters.find(passed);
    if (over) {
      verdict = 'warn';
      rule = `budget:${over.budget.id}`;
      explanation = warned(over, run, attribution);
    }
    if (budgets.length) reservation = { id: randomUUID(), usdMicros: Number(amount), expiresAt: new Date(input.now.getTime() + HOLD_MS).toISOString() };
  }

  const response: DecisionResponse = { id: decisionId, verdict, rule, explanation, reservation, budgets: uses.map(use), attribution };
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
    push,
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
      inputsHash: createHash('sha256')
        .update(JSON.stringify({ subject, estimateUsdMicros: input.estimateUsdMicros ?? null, evidence: input.evidence ?? null }))
        .digest('hex'),
      verdict,
      rule,
      explanation,
      response: response as object,
    },
  });
  await keepAttribution(tx, { orgId: asker.orgId, repositoryId: asker.repositoryId, runId: run.runId, runAttempt: run.runAttempt }, attribution);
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

/**
 * The answer as the caller can read it. An action older than agent budgets sends no evidence, and would take an answer
 * that lists one for an answer that does not fit the API, so they are left out for it. They stop its runs all the same.
 */
export const answerFor = (response: DecisionResponse, sentEvidence: boolean): DecisionResponse =>
  sentEvidence ? response : { ...response, budgets: response.budgets.filter((b) => b.scope !== 'agent') };

/** Wait for every other transaction of the same run attempt: another request of it, or settling it. */
export async function lockRun(tx: Tx, repositoryId: string, runId: bigint, runAttempt: number): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('run:' || ${repositoryId}::text || ':' || ${String(runId)}::text || ':' || ${runAttempt}::int, 0))`;
}

/** Wait for every other transaction that counts or gives back the same push. */
export async function lockPush(tx: Tx, push: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('push:' || ${push}::text, 0))`;
}

/** What a run counts as in its budgets. */
interface Counted {
  /** The branch its branch budgets count it on, or null when none does: on the default branch, and for a tag. */
  branch: string | null;
  /** The push it counts as, "<repository id>:<branch>:<commit>", the same for every workflow and re-run of one push. */
  push: string;
}

/** The run as the workflow_run webhook told the server of it, if it has. */
export interface StoredRun {
  headBranch: string | null;
  headSha: string;
  /** owner/name, null when the fork is gone. */
  headRepository: string | null;
}

/**
 * The branch a run's branch budgets count it on. A branch budget counts every branch but the default one, and a
 * pull request always, whatever its head branch is called. When the server does not know the default branch yet,
 * it counts the branch too, because a budget that applies too often is safer than one that is skipped.
 */
export const branchCounted = (branch: string | null, pullRequest: boolean, defaultBranch: string | null): string | null =>
  branch !== null && (pullRequest || branch !== defaultBranch) ? branch : null;

/**
 * The branch a run of a pull request counts on: the head branch, named with its fork when it comes from one, so
 * that a fork's "main" is neither the default branch nor any branch of the repository itself.
 */
export const pullRequestBranch = (stored: StoredRun, repository: string): string | null =>
  stored.headBranch !== null && stored.headRepository !== null && stored.headRepository !== repository ? `${stored.headRepository}:${stored.headBranch}` : stored.headBranch;

/**
 * What a run that asks counts as, the way the action counts it: the branch and the commit that were pushed. For a
 * push, a schedule or a dispatch the token names them. For a pull request it names the merge commit GitHub makes,
 * or the default branch's latest commit for pull_request_target, so the head comes from the run's workflow_run
 * webhook instead. Until that is in, the run counts as a push of its own: too often, never not at all.
 */
async function countedAs(tx: Tx, { repositoryId, defaultBranch, run }: Asker): Promise<Counted> {
  const counted = (branch: string | null, commit: string): Counted => ({
    branch: branchCounted(branch, run.pullRequest, defaultBranch),
    push: `${run.repositoryId}:${branch ?? run.ref}:${commit}`,
  });
  if (!run.pullRequest) return counted(run.branch, run.sha);
  // Every attempt of a run is for the same commit.
  const stored = await tx.workflowRun.findFirst({
    where: { repositoryId, githubRunId: run.runId },
    select: { headBranch: true, headSha: true, headRepository: true },
  });
  if (stored) return counted(pullRequestBranch(stored, run.repository), stored.headSha);
  // Each push gives a pull_request run a merge commit of its own, but the pull_request_target runs of every push
  // share the default branch's commit, so those are told apart by their run.
  return counted(run.branch, run.event === 'pull_request_target' ? `run-${run.runId}` : run.sha);
}

/**
 * The agents whose budgets count a run, in the order their windows are taken: that of Postgres for text COLLATE "C",
 * which for ids, all of them ASCII, is the order JavaScript sorts them in.
 */
export const countedAgents = (a: Attribution): string[] => budgetAgents(a).sort();

/**
 * The budgets that apply to a run of the repository, in id order: the branch budgets only when the run counts on a
 * branch, and the agent budgets only of the agents it counts for. Every transaction takes the window rows in this
 * order, so two never wait on each other in a circle.
 */
export function budgetsFor(tx: Tx, orgId: string, repositoryId: string, branch: string | null, agents: readonly string[]): Promise<Budget[]> {
  return tx.budget.findMany({
    where: {
      orgId,
      disabledAt: null,
      OR: [
        { scope: 'org' },
        { scope: 'repository', repositoryId },
        ...(branch !== null ? [{ scope: 'branch' as const, repositoryId }] : []),
        ...(agents.length > 0
          ? [{ scope: 'agent' as const, AND: [{ OR: [{ repositoryId: null }, { repositoryId }] }, { OR: [{ agent: null }, { agent: { in: [...agents] } }] }] }]
          : []),
      ],
    },
    orderBy: { id: 'asc' },
  });
}

/**
 * The windows a run counts in at `at`: one for each budget, or for an agent budget that counts each agent on its own,
 * one for each agent the run counts for. They come in the order every transaction takes them: that of the budgets,
 * and then that of `agents`, as countedAgents gives them.
 */
export function slotsOf(budgets: readonly Budget[], branch: string | null, agents: readonly string[], at: Date): Slot[] {
  return budgets.flatMap((budget) => {
    const slot = { budget, branch: '', agent: '', windowStart: windowStart(budget.period, at) };
    if (budget.scope === 'branch') return [{ ...slot, branch: branch! }];
    if (budget.scope === 'agent' && budget.agent === null) return agents.map((agent) => ({ ...slot, agent }));
    return [slot];
  });
}

/** The window's row, made the first time a run falls in it. */
export async function windowFor(tx: Tx, orgId: string, s: Slot): Promise<string> {
  await tx.$executeRaw`
    INSERT INTO budget_window (org_id, budget_id, branch, agent, window_start) VALUES (${orgId}::uuid, ${s.budget.id}::uuid, ${s.branch}, ${s.agent}, ${s.windowStart})
    ON CONFLICT (budget_id, branch, agent, window_start) DO NOTHING`;
  const { id } = await tx.budgetWindow.findUniqueOrThrow({
    where: { budgetId_branch_agent_windowStart: { budgetId: s.budget.id, branch: s.branch, agent: s.agent, windowStart: s.windowStart } },
    select: { id: true },
  });
  return id;
}

/** The windows as they stand without this run: one counter for each slot, in the same order. */
async function currentCounters(tx: Tx, slots: readonly Slot[]): Promise<Counter[]> {
  const counters: Counter[] = slots.map((slot) => ({ ...slot, usedUsdMicros: 0n, pushes: 0, countsPush: false }));
  const rows = await tx.budgetWindow.findMany({
    where: { OR: counters.map((c) => ({ budgetId: c.budget.id, branch: c.branch, agent: c.agent, windowStart: c.windowStart })) },
  });
  for (const c of counters) {
    const row = rows.find((r) => r.budgetId === c.budget.id && r.branch === c.branch && r.agent === c.agent && r.windowStart.getTime() === c.windowStart.getTime());
    if (row) Object.assign(c, { windowId: row.id, usedUsdMicros: row.usedUsdMicros, pushes: row.pushes });
  }
  return counters;
}

/**
 * The average measured cost of the last runs of the same workflow in the same repository that ran to the end, or
 * of any of its workflows when this one has none yet. Runs that were cancelled or skipped, or that a budget
 * stopped, cost only part of a run, so they are left out. A run whose jobs all ran free counts as $0.
 */
async function historyEstimate(tx: Tx, repositoryId: string, workflowPath: string): Promise<bigint> {
  const average = async (workflow: string | null) => {
    const [row] = await tx.$queryRaw<{ estimate: bigint | null }[]>`
      SELECT ceil(avg(total))::bigint AS estimate FROM (
        SELECT (
          SELECT coalesce(sum(c.usd_micros), 0) FROM cost_entry c
          WHERE c.repository_id = r.repository_id AND c.github_run_id = r.github_run_id AND c.run_attempt = r.run_attempt AND c.source = 'measured'
        ) AS total
        FROM workflow_run r
        WHERE r.repository_id = ${repositoryId}::uuid AND (${workflow}::text IS NULL OR r.workflow_path = ${workflow}::text)
          AND r.status = 'completed' AND coalesce(r.conclusion, '') NOT IN ('cancelled', 'skipped')
          AND NOT EXISTS (
            SELECT 1 FROM decision d
            WHERE d.repository_id = r.repository_id AND d.github_run_id = r.github_run_id AND d.run_attempt = r.run_attempt
              AND d.verdict IN ('block', 'require-approval'))
        ORDER BY r.github_updated_at DESC
        LIMIT ${HISTORY_RUNS}
      ) recent`;
    return row?.estimate ?? null;
  };
  return (await average(workflowPath)) ?? (await average(null)) ?? 0n;
}

const passed = (c: Counter): boolean =>
  (c.budget.limitUsdMicros !== null && c.usedUsdMicros > c.budget.limitUsdMicros) || (c.budget.limitPushes !== null && c.pushes > c.budget.limitPushes);

const money = (micros: bigint): string => usd(fromMicros(Number(micros)));

/** "agent claude", or "unknown agents" for the runs whose agent the evidence cannot name. */
const whose = (agent: string): string => (agent === UNKNOWN ? 'unknown agents' : `agent ${agent}`);

function describe({ budget, branch, agent }: Counter, run: RunIdentity): string {
  const the = `the ${periodAdjective(budget.period)} budget of`;
  if (budget.scope === 'org') return `${the} ${run.owner}`;
  if (budget.scope === 'repository') return `${the} ${run.repository}`;
  if (budget.scope === 'branch') return `${the} branch ${branch} in ${run.repository}`;
  const where = budget.repositoryId === null ? run.owner : run.repository;
  return budget.agent === null ? `${the} each agent in ${where}, for ${whose(agent)}` : `${the} ${whose(budget.agent)} in ${where}`;
}

/** After an agent budget's verdict, which agent the run is counted for, and what shows it. */
const agentShown = (c: Counter, attribution: Attribution): string => (c.budget.scope === 'agent' ? ` Agent: ${describeAgent(attribution)}` : '');

function blocked(c: Counter, amount: bigint, run: RunIdentity, attribution: Attribution): string {
  const limit = c.budget.limitUsdMicros;
  const why =
    limit !== null && c.usedUsdMicros + amount > limit
      ? `This run would pass ${describe(c, run)}: ${money(c.usedUsdMicros)} of ${money(limit)} is used or held, and the run needs ${money(amount)}.`
      : `This push would pass ${describe(c, run)}: ${c.pushes} of ${c.budget.limitPushes} pushes are used.`;
  return `${why}${agentShown(c, attribution)}`;
}

function warned(c: Counter, run: RunIdentity, attribution: Attribution): string {
  const limit = c.budget.limitUsdMicros;
  const figure =
    limit !== null && c.usedUsdMicros > limit ? `${money(c.usedUsdMicros)} of ${money(limit)}` : `${c.pushes} of ${c.budget.limitPushes} pushes`;
  return `This run passes ${describe(c, run)}, which only warns: ${figure} with this run.${agentShown(c, attribution)}`;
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
  ...(c.budget.scope === 'agent' ? { agent: c.budget.agent ?? c.agent } : {}),
});
