import { type Bill, type GitHub, type Job, type Run, billJob, mapLimit } from './github.ts';
import { billedMinutes, priceRunner } from './pricing.ts';

export interface Line extends Bill {
  name: string;
  runs: number;
}

export interface Report {
  runs: number;
  total: Bill;
  /** Spent on runs after a newer push had already replaced them. */
  outdated: Bill;
  branches: Line[];
  workflows: Line[];
  actors: Line[];
}

type RunWithJobs = { run: Run; jobs: Job[] };

export async function fetchHistory(gh: GitHub, since: Date, maxRuns = 1000): Promise<RunWithJobs[]> {
  const runs = (await gh.runsSince(since)).runs.slice(0, maxRuns);
  return mapLimit(runs, 10, async (run) => ({ run, jobs: await gh.jobs(run.id) }));
}

/** Forks often push from a branch with the same name, so keep the owner in the key. */
export const branchKey = (r: Run): string => `${r.head_repository?.full_name ?? ''}:${r.head_branch ?? ''}`;

export function buildReport(history: RunWithJobs[], publicRepo: boolean, now: number): Report {
  const total: Bill = { minutes: 0, usd: 0 };
  const outdated: Bill = { minutes: 0, usd: 0 };
  const groups = { branches: new Map<string, Line>(), workflows: new Map<string, Line>(), actors: new Map<string, Line>() };
  const add = (map: Map<string, Line>, name: string, b: Bill): void => {
    const line = map.get(name) ?? { name, runs: 0, minutes: 0, usd: 0 };
    map.set(name, { name, runs: line.runs + 1, minutes: line.minutes + b.minutes, usd: line.usd + b.usd });
  };

  // For each run, find when the next push to the same branch started the same workflow.
  const replacedAt = new Map<number, number>();
  const newest = new Map<string, { sha: string; at: number; next?: number }>();
  for (const { run } of [...history].sort((a, b) => Date.parse(b.run.created_at) - Date.parse(a.run.created_at))) {
    const key = `${run.path}|${run.event}|${branchKey(run)}`;
    const later = newest.get(key);
    const at = Date.parse(run.created_at);
    const next = !later ? undefined : later.sha === run.head_sha ? later.next : later.at;
    if (next !== undefined && (run.event === 'push' || run.event.startsWith('pull_request'))) replacedAt.set(run.id, next);
    newest.set(key, { sha: run.head_sha, at, next });
  }

  for (const { run, jobs } of history) {
    const bill: Bill = { minutes: 0, usd: 0 };
    for (const job of jobs) {
      const b = billJob(job, publicRepo, now);
      bill.minutes += b.minutes;
      bill.usd += b.usd;
      const cut = replacedAt.get(run.id);
      if (cut === undefined || b.minutes === 0) continue;
      const needed = billedMinutes((cut - Date.parse(job.started_at!)) / 60_000);
      const wasted = Math.max(0, b.minutes - needed);
      outdated.minutes += wasted;
      outdated.usd += b.usd === 0 ? 0 : wasted * priceRunner(job.labels).usdPerMinute;
    }
    total.minutes += bill.minutes;
    total.usd += bill.usd;
    add(groups.branches, run.head_branch ?? '(none)', bill);
    add(groups.workflows, run.name || run.path, bill);
    add(groups.actors, run.actor?.login ?? '(unknown)', bill);
  }
  const sorted = (m: Map<string, Line>): Line[] => [...m.values()].sort((a, b) => b.usd - a.usd || b.minutes - a.minutes);
  return {
    runs: history.length,
    total,
    outdated,
    branches: sorted(groups.branches),
    workflows: sorted(groups.workflows),
    actors: sorted(groups.actors),
  };
}
