import { type CostOptions, burstCost, expectedCost, expectedMinutes, lowestCost, worstCost } from './estimate.ts';
import { type PushScenario, normaliseOn, runsPerDay } from './triggers.ts';
import { type ExpandOptions, type JobRun, type Repo, jobsForPush } from './workflow.ts';

export interface Finding {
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
}

export function scan(repo: Repo, o: ScanOptions): ScanResult {
  const jobs = jobsForPush(repo, o.scenario, o);
  const findings: Finding[] = [];
  const file = (path: string): string => path.replace('.github/workflows/', '');

  const hosted = jobs.filter((j) => !j.runner.selfHosted);
  const byJob = Map.groupBy(hosted, (j) => `${j.workflow}::${j.jobId}`);
  for (const group of byJob.values()) {
    const j = group[0]!;
    const where = `${file(j.workflow)} › ${j.jobId}`;
    if (j.external) {
      findings.push({ level: 'info', where, problem: `runs a workflow from another repository (${j.runner.label}), so its cost is a guess`, fixable: false });
      continue;
    }
    if (!j.timeoutSet) {
      const machines = group.length === 1 ? '' : ` on each of ${group.length} machines`;
      findings.push({
        level: 'high',
        where,
        problem: `no timeout-minutes, so a stuck job runs ${j.runner.defaultTimeout >= 60 ? `${j.runner.defaultTimeout / 60} hours` : `${j.runner.defaultTimeout} minutes`}${machines}`,
        usd: worstCost(group, o),
        fixable: true,
      });
    }
    const macs = group.filter((g) => g.runner.usdPerMinute >= 0.062);
    if (macs.length) {
      findings.push({ level: 'medium', where, problem: `uses macOS on every push, which costs 10 times as much as Linux`, usd: worstCost(macs, o), fixable: false });
    }
    if (group.some((g) => g.runner.guessed)) {
      findings.push({ level: 'info', where, problem: `runner "${j.runner.label}" is not a name we know, so its price is a guess`, fixable: false });
    }
  }

  for (const [path, group] of Map.groupBy(jobs, (j) => j.workflow)) {
    if (group.some((j) => !j.cancelledByNewerPush && !j.runner.selfHosted)) {
      findings.push({ level: 'high', where: file(path), problem: 'old runs keep going after a newer push replaces them', fixable: true });
    }
    const events = new Set(group.map((j) => j.event));
    if (events.has('push') && events.has('pull_request')) {
      findings.push({ level: 'medium', where: file(path), problem: 'push and pull_request both fire, so every job runs twice', usd: worstCost(group.filter((j) => j.event === 'push'), o), fixable: false });
    }
  }

  for (const wf of repo.workflows) {
    const schedule = (normaliseOn(wf.on).schedule ?? {}) as unknown;
    const crons = Object.values(schedule as Record<string, { cron?: unknown }>).map((s) => String(s?.cron ?? ''));
    const daily = crons.filter(Boolean).reduce((sum, c) => sum + runsPerDay(c), 0);
    if (daily > 24) findings.push({ level: 'medium', where: file(wf.path), problem: `runs on a schedule up to ${daily} times a day`, fixable: false });
  }

  const rank = { high: 0, medium: 1, info: 2 };
  findings.sort((a, b) => rank[a.level] - rank[b.level] || (b.usd ?? 0) - (a.usd ?? 0));
  return {
    jobs,
    perPush: { lowest: lowestCost(jobs, o), expected: expectedCost(jobs, o), worst: worstCost(jobs, o) },
    agentDay: {
      pushes: o.pushes,
      gap: o.gap,
      expected: burstCost(jobs, o.pushes, o.gap, (j) => expectedMinutes(j, o), o),
      worst: burstCost(jobs, o.pushes, o.gap, (j) => j.timeout, o),
    },
    findings,
  };
}
