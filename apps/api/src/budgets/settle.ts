import { randomUUID } from 'node:crypto';
import { attributeFinished } from '../attribution.ts';
import { type Db, REQUEST_TRANSACTION, type Tx, retrying } from '../db.ts';
import { HttpProblem } from '../problem.ts';
import { branchCounted, budgetsFor, countedAgents, lockPush, lockRun, pullRequestBranch, slotsOf, windowFor } from './decide.ts';

interface Held {
  id: string;
  usdMicros: bigint;
  status: 'held' | 'committed' | 'released';
  measuredAt: Date | null;
}

interface HeldWindow {
  windowId: string;
  usdMicros: bigint;
  push: string;
  countsPush: boolean;
}

/** The reservation's windows, in the order that decisions lock them in: by budget, then by agent, as slotsOf gives them. */
const windowsOf = (tx: Tx, reservationId: string) => tx.$queryRaw<HeldWindow[]>`
  SELECT rw.window_id AS "windowId", rw.usd_micros AS "usdMicros", rw.push, rw.counts_push AS "countsPush"
  FROM reservation_window rw JOIN budget_window w ON w.id = rw.window_id
  WHERE rw.reservation_id = ${reservationId}::uuid
  ORDER BY w.budget_id, w.agent COLLATE "C"`;

/**
 * Put what a run was measured to cost in place of what it held, in every window it holds. `run` is for the
 * workflow_run webhook that says the run completed; `job` for a job that completed after that, whose cost then
 * comes on top. A run that was released still counts what its jobs cost, and one that held nothing is entered
 * now. Settling again with the same ledger changes nothing.
 */
export async function settleRun(tx: Tx, repositoryId: string, runId: bigint, runAttempt: number, after: 'run' | 'job'): Promise<void> {
  // A decision for this run attempt may be under way. Wait for it, so that a run that asked is settled at what it
  // holds, and never entered besides as one that held nothing.
  await lockRun(tx, repositoryId, runId, runAttempt);
  let [reservation] = await tx.$queryRaw<Held[]>`
    SELECT id, usd_micros AS "usdMicros", status::text AS status, measured_at AS "measuredAt" FROM reservation
    WHERE repository_id = ${repositoryId}::uuid AND github_run_id = ${runId} AND run_attempt = ${runAttempt}
    FOR UPDATE`;
  if (!reservation) {
    // A run that still goes on may yet ask, from a job that has not started.
    if (after === 'job') return;
    reservation = await enterUnreserved(tx, repositoryId, runId, runAttempt);
    if (!reservation) return;
  }
  // A job that finishes while the run still goes on is settled with the run.
  if (after === 'job' && reservation.measuredAt === null) return;

  const [{ measured } = { measured: 0n }] = await tx.$queryRaw<{ measured: bigint }[]>`
    SELECT coalesce(sum(usd_micros), 0)::bigint AS measured FROM cost_entry
    WHERE repository_id = ${repositoryId}::uuid AND github_run_id = ${runId} AND run_attempt = ${runAttempt} AND source = 'measured'`;
  for (const w of await windowsOf(tx, reservation.id)) {
    await tx.$executeRaw`UPDATE budget_window SET used_usd_micros = used_usd_micros + ${measured - w.usdMicros} WHERE id = ${w.windowId}::uuid`;
  }
  await tx.$executeRaw`UPDATE reservation_window SET usd_micros = ${measured} WHERE reservation_id = ${reservation.id}::uuid`;
  await tx.$executeRaw`
    UPDATE reservation SET usd_micros = ${measured}, status = CASE WHEN status = 'released' THEN status ELSE 'committed' END,
      measured_at = now(), updated_at = now()
    WHERE id = ${reservation.id}::uuid`;
}

/** The events whose runs are for a pull request, as the workflow_run webhook names them. */
const PULL_REQUEST_RUNS = new Set(['pull_request', 'pull_request_target', 'pull_request_review', 'pull_request_review_comment']);

/**
 * Enter a run attempt that finished holding nothing: one that never asked, as when only its failed jobs are run
 * again and the job that asks is not one of them, or when its workflow leaves the action out; or one that a budget
 * stopped. What its jobs cost counts all the same, in every budget that applies to it, those of the agent it is for
 * among them, and in the windows it started in, so that the runs that do ask see it. It counts no push, as only a
 * run that asks does.
 */
async function enterUnreserved(tx: Tx, repositoryId: string, runId: bigint, runAttempt: number): Promise<Held | undefined> {
  const run = await tx.workflowRun.findUnique({
    where: { githubRunId_runAttempt: { githubRunId: runId, runAttempt } },
    select: {
      repositoryId: true,
      event: true,
      headBranch: true,
      headSha: true,
      headRepository: true,
      actor: true,
      triggeringActor: true,
      startedAt: true,
      createdAt: true,
      repository: { select: { orgId: true, fullName: true, defaultBranch: true } },
    },
  });
  if (!run || run.repositoryId !== repositoryId) return undefined;
  const { orgId, fullName, defaultBranch } = run.repository;
  const pullRequest = PULL_REQUEST_RUNS.has(run.event);
  const branch = branchCounted(pullRequest ? pullRequestBranch(run, fullName) : run.headBranch, pullRequest, defaultBranch);
  const at = run.startedAt ?? run.createdAt;
  const agents = countedAgents(await attributeFinished(tx, { orgId, repositoryId, runId, runAttempt }, run));
  const windows: string[] = [];
  for (const slot of slotsOf(await budgetsFor(tx, orgId, repositoryId, branch, agents), branch, agents, at)) windows.push(await windowFor(tx, orgId, slot));
  const id = randomUUID();
  await tx.reservation.create({
    data: {
      id,
      orgId,
      repositoryId,
      githubRunId: runId,
      runAttempt,
      usdMicros: 0n,
      estimateUsdMicros: 0n,
      status: 'committed',
      expiresAt: at,
      windows: { create: windows.map((windowId) => ({ orgId, windowId, usdMicros: 0n, push: '', countsPush: false })) },
    },
  });
  return { id, usdMicros: 0n, status: 'committed', measuredAt: null };
}

export interface Releaser {
  repositoryId: string;
  runId: bigint;
  runAttempt: number;
}

/**
 * Give back what a run holds, when it will not run after all: its dollars, and its push unless another run of the
 * same push still holds it. Only the run that holds the reservation may release it; to anyone else it does not
 * exist. Releasing twice is the same as once. A run that finished keeps what it cost, and what the jobs of a
 * released run cost still counts once they finish.
 */
export const release = (db: Db, reservationId: string, by: Releaser): Promise<void> =>
  retrying(() =>
    db.$transaction(async (tx) => {
      const [reservation] = await tx.$queryRaw<Held[]>`
        SELECT id, usd_micros AS "usdMicros", status::text AS status, measured_at AS "measuredAt" FROM reservation
        WHERE id = ${reservationId}::uuid AND repository_id = ${by.repositoryId}::uuid AND github_run_id = ${by.runId} AND run_attempt = ${by.runAttempt}
        FOR UPDATE`;
      if (!reservation) throw new HttpProblem(404, 'Not Found', 'This run holds no such reservation.');
      if (reservation.status === 'released') return;
      if (reservation.status === 'committed') throw new HttpProblem(409, 'Conflict', 'The run already finished, so what it cost stays counted.');
      await giveBack(tx, reservation.id);
    }, REQUEST_TRANSACTION),
  );

async function giveBack(tx: Tx, reservationId: string): Promise<void> {
  // Every window of a reservation counts the same push. From here on the other runs of that push wait, so runs that
  // give it back at once agree on which of them still counts it, and a run that asks meanwhile finds it either
  // counted or given back. Which windows this run counts the push in is read only now, after others changed it.
  const [first] = await tx.$queryRaw<{ push: string }[]>`SELECT push FROM reservation_window WHERE reservation_id = ${reservationId}::uuid LIMIT 1`;
  if (first) await lockPush(tx, first.push);

  for (const w of await windowsOf(tx, reservationId)) {
    // The window first, as decisions and settling take it, before the rows of other runs in it.
    await tx.$executeRaw`UPDATE budget_window SET used_usd_micros = used_usd_micros - ${w.usdMicros} WHERE id = ${w.windowId}::uuid`;
    if (!w.countsPush) continue;
    // Another live run of the same push takes the push over; only the last one gives it back.
    const heir = await tx.$executeRaw`
      UPDATE reservation_window SET counts_push = true
      WHERE (reservation_id, window_id) = (
        SELECT rw.reservation_id, rw.window_id FROM reservation_window rw JOIN reservation r ON r.id = rw.reservation_id
        WHERE rw.window_id = ${w.windowId}::uuid AND rw.push = ${w.push} AND rw.reservation_id <> ${reservationId}::uuid AND r.status <> 'released'
        LIMIT 1 FOR UPDATE OF rw)`;
    if (heir === 0) {
      await tx.$executeRaw`DELETE FROM window_push WHERE window_id = ${w.windowId}::uuid AND push = ${w.push}`;
      await tx.$executeRaw`UPDATE budget_window SET pushes = pushes - 1 WHERE id = ${w.windowId}::uuid`;
    }
  }
  await tx.$executeRaw`UPDATE reservation_window SET usd_micros = 0, counts_push = false WHERE reservation_id = ${reservationId}::uuid`;
  await tx.$executeRaw`UPDATE reservation SET usd_micros = 0, status = 'released', updated_at = now() WHERE id = ${reservationId}::uuid`;
}

/**
 * A run not heard of again before its reservation expires counts as finished at its estimate. If its run webhook
 * comes later, settling still puts the measured cost in place. Returns how many expired.
 */
export const expireReservations = (db: Db, now: Date): Promise<number> =>
  db.$executeRaw`UPDATE reservation SET status = 'committed', updated_at = now() WHERE status = 'held' AND expires_at <= ${now}`;
