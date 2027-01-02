import { billedMinutes, priceRunner } from './pricing.ts';

/** The fields of a job that decide what GitHub bills for it. The REST API and the workflow_job webhook both have them. */
export interface BillableJob {
  labels: string[];
  status: string;
  conclusion: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface Bill {
  minutes: number;
  usd: number;
}

export const minutesBetween = (from: string, to: number): number => (to - Date.parse(from)) / 60_000;

/** What GitHub bills for a job. A job that is still running is billed up to now. */
export function billJob(job: BillableJob, publicRepo: boolean, now: number): Bill {
  if (!job.started_at || job.conclusion === 'skipped' || job.status === 'queued' || job.labels.length === 0) return { minutes: 0, usd: 0 };
  const runner = priceRunner(job.labels);
  const end = job.completed_at ? Date.parse(job.completed_at) : now;
  const minutes = billedMinutes(Math.max(minutesBetween(job.started_at, end), 1 / 60));
  return { minutes: runner.selfHosted ? 0 : minutes, usd: publicRepo && runner.standard ? 0 : minutes * runner.usdPerMinute };
}
