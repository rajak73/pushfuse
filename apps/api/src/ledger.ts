import { billJob } from '@pushfuse/core/billing';
import { toMicros } from '@pushfuse/core/money';
import { PRICE_LIST } from '@pushfuse/core/pricing';
import type { Tx } from './db.ts';
import type { JobInfo } from './webhooks/payloads.ts';

export interface JobCost {
  orgId: string;
  repositoryId: string;
  publicRepo: boolean;
  job: JobInfo & { completedAt: string };
}

/**
 * Record what a finished job cost, measured the way GitHub bills it and at the current price list. A job is
 * recorded once, however often its webhook arrives. Jobs GitHub does not bill, such as skipped and self-hosted
 * ones, leave no row.
 */
export async function recordJobCost(tx: Tx, { orgId, repositoryId, publicRepo, job }: JobCost): Promise<void> {
  const bill = billJob(
    { labels: job.labels, status: job.status, conclusion: job.conclusion, started_at: job.startedAt, completed_at: job.completedAt },
    publicRepo,
    Date.parse(job.completedAt),
  );
  if (bill.minutes === 0) return;
  await tx.costEntry.createMany({
    data: {
      orgId,
      repositoryId,
      branch: job.headBranch,
      source: 'measured',
      minutes: bill.minutes,
      usdMicros: BigInt(toMicros(bill.usd)),
      priceVersion: PRICE_LIST.version,
      githubRunId: job.runId,
      runAttempt: job.runAttempt,
      occurredAt: new Date(job.completedAt),
      reference: `job:${job.id}`,
    },
    skipDuplicates: true,
  });
}
