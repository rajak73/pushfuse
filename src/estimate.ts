import { billedMinutes } from '@pushfuse/core/pricing';
import type { JobRun } from './workflow.ts';

interface Seen {
  average: number;
  longest: number;
  runs: number;
}
/** Run times seen for each job, in minutes. Keyed by `workflow path::job name`, with the matrix values taken out. */
export type Durations = Record<string, Seen>;

/** GitHub writes "test (ubuntu-latest, 22)" and "call (1) / inner". Take the matrix values out of each part. */
export const plainName = (name: string): string =>
  name.split(' / ').map((part) => part.replace(/ \([^()]*\)$/, '')).join(' / ');

/**
 * What we know about a job. Its name may hold expressions, which match any text.
 * Jobs of a workflow that others call are recorded under the caller, so leave out `path` to look everywhere.
 */
export function history(durations: Durations, path: string | undefined, names: string[]): Seen | undefined {
  const literal = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const name of names) {
    const pattern = plainName(name).split(/\$\{\{.*?\}\}/).map(literal).join('.*');
    const re = new RegExp(`^${path === undefined ? '(?:.* / )?' : ''}${pattern}$`);
    const hits = Object.entries(durations)
      .filter(([key]) => {
        const at = key.indexOf('::');
        return (path === undefined || key.slice(0, at) === path) && re.test(key.slice(at + 2));
      })
      .map(([, seen]) => seen);
    if (hits.length === 0) continue;
    const runs = hits.reduce((n, h) => n + h.runs, 0);
    return {
      average: hits.reduce((n, h) => n + h.average * h.runs, 0) / runs,
      longest: Math.max(...hits.map((h) => h.longest)),
      runs,
    };
  }
  return undefined;
}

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
  const seen = history(o.durations ?? {}, job.startedBy, [job.fullName]);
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
