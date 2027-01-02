import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from './generated/prisma/client.ts';

export type Db = PrismaClient;
/** The client inside a transaction. Code that takes one never commits on its own. */
export type Tx = Prisma.TransactionClient;

export const createDb = (databaseUrl: string): Db => new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

/**
 * For the transactions of a request. When many runs of one push ask or give back at once, each waits in turn for
 * the same locks and holds a connection while it waits, so the others may wait longer than Prisma's 2 seconds for
 * a connection of their own.
 */
export const REQUEST_TRANSACTION = { maxWait: 10_000, timeout: 20_000 } as const;

/** Postgres gave up on the transaction so that another could go on: a deadlock or a serialization failure. */
const GAVE_UP = new Set(['40P01', '40001']);

export function isRetryable(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === 'P2034') return true;
  // Raw queries report the Postgres code through the driver adapter instead.
  const cause = (error.meta as { driverAdapterError?: { cause?: { originalCode?: unknown } } } | undefined)?.driverAdapterError?.cause;
  return typeof cause?.originalCode === 'string' && GAVE_UP.has(cause.originalCode);
}

/**
 * No transaction could start within maxWait, or one ran past its timeout: as when every connection stays busy while
 * many runs of one account wait in turn for the same window. Nothing of it was kept, so the request can be made again.
 */
export const isBusy = (error: unknown): boolean => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2028';

/** Run a transaction again when Postgres gave up on it, a few times, as Postgres expects the client to. */
export async function retrying<T>(work: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt >= attempts || !isRetryable(error)) throw error;
    }
  }
}
