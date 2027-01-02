import { type Bill, billJob } from '@pushfuse/core/billing';
import { billedMinutes, priceRunner } from '@pushfuse/core/pricing';
import { basis } from '@pushfuse/core/sources';
import { type GitHub, type Job, type Run, mapLimit } from './github.ts';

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

export type RunWithJobs = { run: Run; jobs: Job[] };

/** What one job was billed, and how much of that came after a newer push had replaced its run. */
export interface JobCost {
  run: Run;
  job: Job;
  bill: Bill;
  outdated: Bill;
}

export async function fetchHistory(gh: GitHub, since: Date, maxRuns = 1000): Promise<RunWithJobs[]> {
  const runs = (await gh.runsSince(since)).runs.slice(0, maxRuns);
  return mapLimit(runs, 10, async (run) => ({ run, jobs: await gh.jobs(run.id) }));
}

/** Forks often push from a branch with the same name, so keep the owner in the key. */
export const branchKey = (r: Run): string => `${r.head_repository?.full_name ?? ''}:${r.head_branch ?? ''}`;

/** For each run, when the next push to the same branch started the same workflow. */
function replacements(history: RunWithJobs[]): Map<number, number> {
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
  return replacedAt;
}

/** Every job of the history with what it was billed. The report and the CSV both add up these. */
export function jobCosts(history: RunWithJobs[], publicRepo: boolean, now: number): JobCost[] {
  const replacedAt = replacements(history);
  return history.flatMap(({ run, jobs }) =>
    jobs.map((job) => {
      const bill = billJob(job, publicRepo, now);
      const cut = replacedAt.get(run.id);
      if (cut === undefined || bill.minutes === 0) return { run, job, bill, outdated: { minutes: 0, usd: 0 } };
      const wasted = Math.max(0, bill.minutes - billedMinutes((cut - Date.parse(job.started_at!)) / 60_000));
      return { run, job, bill, outdated: { minutes: wasted, usd: bill.usd === 0 ? 0 : wasted * priceRunner(job.labels).usdPerMinute } };
    }),
  );
}

export function buildReport(history: RunWithJobs[], publicRepo: boolean, now: number): Report {
  const total: Bill = { minutes: 0, usd: 0 };
  const outdated: Bill = { minutes: 0, usd: 0 };
  const perRun = new Map<number, Bill>();
  for (const c of jobCosts(history, publicRepo, now)) {
    const bill = perRun.get(c.run.id) ?? { minutes: 0, usd: 0 };
    perRun.set(c.run.id, { minutes: bill.minutes + c.bill.minutes, usd: bill.usd + c.bill.usd });
    total.minutes += c.bill.minutes;
    total.usd += c.bill.usd;
    outdated.minutes += c.outdated.minutes;
    outdated.usd += c.outdated.usd;
  }

  const groups = { branches: new Map<string, Line>(), workflows: new Map<string, Line>(), actors: new Map<string, Line>() };
  const add = (map: Map<string, Line>, name: string, b: Bill): void => {
    const line = map.get(name) ?? { name, runs: 0, minutes: 0, usd: 0 };
    map.set(name, { name, runs: line.runs + 1, minutes: line.minutes + b.minutes, usd: line.usd + b.usd });
  };
  for (const { run } of history) {
    const bill = perRun.get(run.id) ?? { minutes: 0, usd: 0 };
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

const CSV_COLUMNS = [
  'started_at', 'repository', 'workflow', 'workflow_path', 'run_id', 'run_attempt', 'event', 'branch', 'head_repository', 'actor',
  'job', 'runner', 'minutes', 'usd', 'outdated_minutes', 'outdated_usd', 'source', 'prices',
] as const;

/** A text cell. One that a spreadsheet would read as a formula gets a leading quote, so it stays text. */
function text(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Enough places for any price times whole minutes, without the float noise of sums such as 0.018000000000000002. */
const amount = (n: number): string => String(Number(n.toFixed(6)));

/**
 * One line per job that GitHub billed, for a spreadsheet. The minutes and dollars add up to the report's
 * totals, because both come from `jobCosts`.
 */
export function reportCsv(costs: JobCost[], repository: string): string {
  const { source, prices = '' } = basis('measured');
  const rows = costs
    .filter((c) => c.bill.minutes > 0)
    .map(({ run, job, bill, outdated }) => [
      text(job.started_at ?? ''),
      text(repository),
      text(run.name || run.path),
      text(run.path),
      String(run.id),
      String(run.run_attempt ?? 1),
      text(run.event),
      text(run.head_branch ?? ''),
      text(run.head_repository?.full_name ?? ''),
      text(run.actor?.login ?? ''),
      text(job.name),
      text(job.labels.join(', ')),
      String(bill.minutes),
      amount(bill.usd),
      String(outdated.minutes),
      amount(outdated.usd),
      source,
      prices,
    ].join(','));
  return `${[CSV_COLUMNS.join(','), ...rows].join('\n')}\n`;
}
