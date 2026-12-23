import { billedMinutes } from './pricing.ts';
import type { JobRun } from './workflow.ts';

/** Longest and average run time seen for a job, in minutes. Keyed by `workflow path::job name`. */
export type Durations = Record<string, { average: number; longest: number; runs: number }>;

export interface CostOptions {
  /** Standard runners cost nothing in public repositories. */
  publicRepo?: boolean;
  /** How long a job takes when we have never seen it run. */
  assumeMinutes?: number;
  durations?: Durations;
}

export const rate = (job: JobRun, o: CostOptions): number =>
  o.publicRepo && job.runner.standard ? 0 : job.runner.usdPerMinute;

export function expectedMinutes(job: JobRun, o: CostOptions): number {
  const seen = o.durations?.[`${job.workflow}::${job.jobName}`] ?? o.durations?.[`${job.workflow}::${job.jobId}`];
  return Math.min(job.timeout, seen?.average ?? o.assumeMinutes ?? 5);
}

/** True when run times come from this repository's own history and not from a guess. */
export const isMeasured = (o: CostOptions): boolean => Object.keys(o.durations ?? {}).length > 0;

const total = (jobs: JobRun[], minutes: (j: JobRun) => number, o: CostOptions): number =>
  jobs.reduce((sum, j) => sum + billedMinutes(minutes(j)) * rate(j, o), 0);

/** Every job ends within its first minute, and jobs that may be skipped are. */
export const lowestCost = (jobs: JobRun[], o: CostOptions): number => total(jobs.filter((j) => !j.maybe), () => 1, o);
/** Every job takes as long as it usually does. */
export const expectedCost = (jobs: JobRun[], o: CostOptions): number => total(jobs, (j) => expectedMinutes(j, o), o);
/** Every job hangs until GitHub stops it. */
export const worstCost = (jobs: JobRun[], o: CostOptions): number => total(jobs, (j) => j.timeout, o);

/**
 * Cost of an agent that pushes `pushes` times, `gap` minutes apart.
 * Jobs that a newer push cancels are only billed until that push arrives.
 */
export function burstCost(jobs: JobRun[], pushes: number, gap: number, minutes: (j: JobRun) => number, o: CostOptions): number {
  if (pushes < 1) return 0;
  const last = total(jobs, minutes, o);
  const earlier = total(jobs, (j) => (j.cancelledByNewerPush ? Math.min(minutes(j), gap) : minutes(j)), o);
  return last + earlier * (pushes - 1);
}
