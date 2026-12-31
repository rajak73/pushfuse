import { type CostOptions, burstCost, expectedCost, expectedMinutes, lowestCost, worstCost } from './estimate.ts';
import { type PushScenario, normaliseOn, runsPerDay } from './triggers.ts';
import { type ExpandOptions, type JobRun, type Repo, jobsForPush } from './workflow.ts';

export interface Finding {
  /** Short name that stays the same when the wording changes. */
  rule: 'no-timeout' | 'old-runs' | 'runs-twice' | 'macos' | 'schedule' | 'open-matrix' | 'unknown-runner' | 'other-repository';
  level: 'high' | 'medium' | 'info';
  where: string;
  problem: string;
  /** Worst-case dollars this adds to one push, where that makes sense. */
  usd?: number;
  fixable: boolean;
}

export interface ScanResult {
  jobs: JobRun[];
  perPush: { lowest: number; expected: number; worst: number };
  agentDay: { pushes: number; gap: number; expected: number; worst: number };
  findings: Finding[];
}

export interface ScanOptions extends CostOptions, ExpandOptions {
  scenario: PushScenario;
  pushes: number;
  /** Minutes between two pushes. */
  gap: number;
  /** Show what the same jobs would cost in a private repository. */
  asPrivate?: boolean;
}

/** How many jobs there are in words, and why that number may be off. */
export function countJobs(jobs: JobRun[]): { text: string; notes: string[] } {
  const maybe = jobs.filter((j) => j.maybe).length;
  const open = jobs.some((j) => j.open);
  const about = maybe && open ? 'about ' : maybe ? 'up to ' : open ? 'at least ' : '';
  const notes = [];
  if (maybe) notes.push(`${maybe} of them may be skipped, depending on conditions that are only known at run time.`);
  if (open) notes.push('A script builds part of the list at run time, so there may be many more.');
  return { text: `${about}${jobs.length} job${jobs.length === 1 ? '' : 's'}`, notes };
}

export function scan(repo: Repo, o: ScanOptions): ScanResult {
  const jobs = jobsForPush(repo, o.scenario, o);
  const cost: CostOptions = o.asPrivate ? { ...o, publicRepo: false } : o;
  const findings: Finding[] = [];
  const file = (path: string): string => path.replace(/^\.github\/workflows\//, '');

  const hosted = jobs.filter((j) => !j.runner.selfHosted);
  const byJob = Map.groupBy(hosted, (j) => `${j.workflow}::${j.jobId}`);
  for (const group of byJob.values()) {
    const j = group[0]!;
    const where = `${file(j.workflow)} › ${j.jobId}`;
    if (j.external) {
      findings.push({ rule: 'other-repository', level: 'info', where, problem: `runs a workflow from another repository (${j.runner.label}), so its cost is a guess`, fixable: false });
      continue;
    }
    if (!j.timeoutSet) {
      const machines = group.length === 1 ? '' : ` on each of ${group.length} machines`;
      findings.push({
        rule: 'no-timeout',
        level: 'high',
        where,
        problem: `no timeout-minutes, so a stuck job runs ${j.runner.defaultTimeout >= 60 ? `${j.runner.defaultTimeout / 60} hours` : `${j.runner.defaultTimeout} minutes`}${machines}`,
        usd: worstCost(group, cost),
        fixable: j.workflow.startsWith('.github/'),
      });
    }
    if (j.open) {
      findings.push({ rule: 'open-matrix', level: 'info', where, problem: 'builds its matrix at run time, so there may be many more of these jobs', fixable: false });
    }
    const macs = group.filter((g) => g.runner.macos);
    if (macs.length) {
      findings.push({ rule: 'macos', level: 'medium', where, problem: `uses macOS on every push, which costs 10 times as much as Linux`, usd: worstCost(macs, cost), fixable: false });
    }
    if (group.some((g) => g.runner.guessed)) {
      findings.push({ rule: 'unknown-runner', level: 'info', where, problem: `runner "${j.runner.label}" is not a name we know, so its price is a guess`, fixable: false });
    }
  }

  for (const [path, group] of Map.groupBy(jobs, (j) => j.startedBy)) {
    if (group.some((j) => !j.cancelledByNewerPush && !j.runner.selfHosted)) {
      findings.push({ rule: 'old-runs', level: 'high', where: file(path), problem: 'old runs keep going after a newer push replaces them', fixable: true });
    }
    const jobsOf = (event: string): JobRun[] => group.filter((j) => j.event === event);
    const onPullRequest = new Set(jobsOf('pull_request').map((j) => j.fullName));
    const twice = jobsOf('push').filter((j) => onPullRequest.has(j.fullName));
    if (twice.length > 0) {
      findings.push({ rule: 'runs-twice', level: 'medium', where: file(path), problem: `push and pull_request both fire, so ${twice.length === jobsOf('push').length ? 'every job runs' : 'some jobs run'} twice`, usd: worstCost(twice, cost), fixable: false });
    }
  }

  for (const wf of repo.workflows) {
    const schedule = (normaliseOn(wf.on).schedule ?? {}) as unknown;
    const crons = Object.values(schedule as Record<string, { cron?: unknown }>).map((s) => String(s?.cron ?? ''));
    const daily = crons.filter(Boolean).reduce((sum, c) => sum + runsPerDay(c), 0);
    if (daily > 24) findings.push({ rule: 'schedule', level: 'medium', where: file(wf.path), problem: `runs on a schedule up to ${daily} times a day`, fixable: false });
  }

  const rank = { high: 0, medium: 1, info: 2 };
  findings.sort((a, b) => rank[a.level] - rank[b.level] || (b.usd ?? 0) - (a.usd ?? 0));
  return {
    jobs,
    perPush: { lowest: lowestCost(jobs, cost), expected: expectedCost(jobs, cost), worst: worstCost(jobs, cost) },
    agentDay: {
      pushes: o.pushes,
      gap: o.gap,
      expected: burstCost(jobs, o.pushes, o.gap, (j) => expectedMinutes(j, cost), cost),
      worst: burstCost(jobs, o.pushes, o.gap, (j) => j.timeout, cost),
    },
    findings,
  };
}
