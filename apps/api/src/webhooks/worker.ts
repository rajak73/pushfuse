import { setTimeout as sleep } from 'node:timers/promises';
import type { FastifyBaseLogger } from 'fastify';
import { expireReservations } from '../budgets/settle.ts';
import type { Db } from '../db.ts';
import { handle } from './handlers.ts';
import { PayloadError } from './payloads.ts';

/** A delivery that failed this often is left as failed, for a person to look at. */
export const MAX_ATTEMPTS = 8;
/** Seconds before attempt n + 1: 30 s, then doubling, up to an hour. */
export const backoffSeconds = (attempts: number): number => Math.min(30 * 2 ** (attempts - 1), 3600);

interface Claimed {
  id: string;
  event: string;
  payload: unknown;
  attempts: number;
  receivedAt: Date;
}

/**
 * Process one due delivery, in one transaction with everything it changes. The row stays locked until the
 * commit, so no other worker takes it, and it is marked done in the same commit as its effects: a crash leaves it
 * pending, never half applied. Returns false when nothing is due.
 */
export async function processNext(db: Db, log?: FastifyBaseLogger): Promise<boolean> {
  let claimed: Claimed | undefined;
  try {
    return await db.$transaction(
      async (tx) => {
        [claimed] = await tx.$queryRaw<Claimed[]>`
          SELECT id, event, payload, attempts, received_at AS "receivedAt" FROM webhook_delivery
          WHERE status = 'pending' AND next_attempt_at <= now()
          ORDER BY received_at, id
          LIMIT 1
          FOR UPDATE SKIP LOCKED`;
        if (!claimed) return false;
        await handle(tx, claimed.event, claimed.payload, claimed.receivedAt);
        await tx.$executeRaw`
          UPDATE webhook_delivery SET status = 'done', attempts = attempts + 1, processed_at = now(), error = NULL
          WHERE id = ${claimed.id}::uuid`;
        return true;
      },
      { maxWait: 10_000, timeout: 60_000 },
    );
  } catch (error) {
    // No delivery was taken, so the database itself failed. The caller waits and tries again.
    if (!claimed) throw error;
    await recordFailure(db, claimed, error);
    log?.warn({ delivery: claimed.id, event: claimed.event, err: error }, 'webhook delivery failed');
    return true;
  }
}

/** A payload that lacks what the server needs fails for good. Anything else is tried again later. */
async function recordFailure(db: Db, delivery: Claimed, error: unknown): Promise<void> {
  const attempts = delivery.attempts + 1;
  const final = error instanceof PayloadError || attempts >= MAX_ATTEMPTS;
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
  await db.$executeRaw`
    UPDATE webhook_delivery
    SET attempts = ${attempts}, error = ${message}, status = ${final ? 'failed' : 'pending'}::"DeliveryStatus",
      next_attempt_at = now() + make_interval(secs => ${backoffSeconds(attempts)}::double precision)
    WHERE id = ${delivery.id}::uuid AND status = 'pending'`;
}

/** How many deliveries a worker takes in one turn, before it commits the reservations that expired. */
export const BATCH = 100;

/**
 * Process every due delivery, or at most `max`, or stop after the current one once the signal says so. Returns how
 * many were taken.
 */
export async function drain(db: Db, log?: FastifyBaseLogger, signal?: AbortSignal, max = Number.POSITIVE_INFINITY): Promise<number> {
  let taken = 0;
  while (taken < max && !signal?.aborted && (await processNext(db, log))) taken++;
  return taken;
}

/**
 * One turn of the worker: a batch of deliveries, then the reservations whose runs were not heard of again in time.
 * The batch keeps a backlog from holding those up. Returns true when the batch was full, so more may be waiting.
 */
export async function workOnce(db: Db, log: FastifyBaseLogger, signal?: AbortSignal, now = new Date(), batch = BATCH): Promise<boolean> {
  const taken = await drain(db, log, signal, batch);
  const expired = await expireReservations(db, now);
  if (expired) log.info({ expired }, 'reservations expired at their estimate');
  return taken === batch;
}

/** Take turns until the signal says stop, waiting between them when nothing is left. A database outage is logged and waited out. */
export async function runWorker(db: Db, log: FastifyBaseLogger, signal: AbortSignal, intervalMs = 1000): Promise<void> {
  while (!signal.aborted) {
    let more = false;
    try {
      more = await workOnce(db, log, signal);
    } catch (error) {
      log.error({ err: error }, 'webhook worker could not reach the database');
    }
    if (!more) await sleep(intervalMs, undefined, { signal }).catch(() => undefined);
  }
}
