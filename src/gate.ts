import { billJob } from '@pushfuse/core/billing';
import { priceRunner } from '@pushfuse/core/pricing';
import type { Config } from './config.ts';
import { type FailureKind, type GitHub, GitHubError, type Run } from './github.ts';
import { type Passed, type Usage, passedLimit } from './limits.ts';
import { branchKey } from './report.ts';

const HOUR = 3_600_000;
const RATE_LIMIT_RESERVE = 200;
export const DEFAULT_JOB_REQUESTS = 100;

/** Why the check could not see everything it needed. */
export interface Gap {
  kind: 'rate-limited' | 'forbidden' | 'unavailable' | 'incomplete';
  /** What happened, for people. */
  detail: string;
  /** When GitHub said to try again, in milliseconds since 1970. */
  retryAt?: number;
}

/** The answer to "may this pull request go past its branch limits?". */
export interface Override {
  granted: boolean;
  /** Who let it through, or why nobody could, for people. */
  note: string;
}

export interface GateInput {
  branch: string;
  /** "owner/name" the branch lives in, which differs for forks, and is empty when the fork is gone. */
  headRepository: string;
  /** Commit this run was started for. */
  sha: string;
  limits: Config['limits'];
  defaultBranch?: string;
  publicRepo: boolean;
  maxJobRequests?: number;
  /** Asked at most once, when a branch limit is passed. */
  override?: () => Promise<Override>;
  now?: number;
}

export interface GateResult {
  usage: Usage;
  /** The limit that stopped the push, if one did. */
  over?: Passed;
  /** Set when a branch limit was passed and someone was asked to lift it. */
  override?: Override;
  /** The branch limit the override lifted, when it did. */
  lifted?: Passed;
  /** Why the costs are lower bounds, if not all runs were counted. */
  partial?: string;
  /** What kept the check from proving the push is under budget. Absent when it stopped at a limit, or chose to. */
  gap?: Gap;
  /** Runner labels that are not on GitHub's price list, so their price is a guess. */
  guessed: string[];
  /** The limits that applied, which are fewer on the default branch. */
  limits: Config['limits'];
}

/** A job list that could not be read. One that is not there is missing data, not a missing permission. */
function jobsGap(error: unknown): Gap {
  const kind: FailureKind = error instanceof GitHubError ? error.kind : 'unavailable';
  return {
    kind: kind === 'not-found' ? 'unavailable' : kind,
    detail: (error as Error).message,
    retryAt: error instanceof GitHubError ? error.retryAt : undefined,
  };
}

/**
 * A first attempt that has not started, or ended before any job could, has nothing to bill, so its jobs need
 * not be read. Re-runs are read anyway, because the jobs of earlier attempts were billed.
 */
const NOT_STARTED = new Set(['requested', 'pending']);
const NEVER_RAN = new Set(['startup_failure', 'action_required', 'skipped']);
const billsNothing = (run: Run): boolean =>
  run.run_attempt === 1 && (NOT_STARTED.has(run.status) || NEVER_RAN.has(run.conclusion ?? ''));

/**
 * Check what the branch and the repository really used, from GitHub's own run history.
 * Cheap checks come first, and reading stops as soon as a limit is passed that nobody lifts.
 * The run list is needed for any answer, so a failure to read it throws. A failure to read jobs becomes a gap.
 */
export async function gate(gh: GitHub, input: GateInput): Promise<GateResult> {
  const now = input.now ?? Date.now();
  // A busy team merges to the default branch all day, so only the limit for the whole repository counts there.
  const onDefault = input.branch === input.defaultBranch;
  const limits = onDefault ? { ...input.limits, pushesPerHour: Infinity, usdPerBranchPerDay: Infinity } : input.limits;
  const repoOnly = { ...limits, pushesPerHour: Infinity, usdPerBranchPerDay: Infinity };
  const { runs, truncated } = await gh.runsSince(new Date(now - 24 * HOUR));
  const mine = `${input.headRepository}:${input.branch}`.toLowerCase();
  const isMine = (r: Run): boolean => branchKey(r).toLowerCase() === mine;
  const onBranch = runs.filter(isMine);

  const shas = new Set(onBranch.filter((r) => Date.parse(r.created_at) > now - HOUR).map((r) => r.head_sha));
  shas.add(input.sha);
  const usage: Usage = { branchPushesLastHour: shas.size, branchUsd: 0, repoUsd: 0 };

  let override: Override | undefined;
  let lifted: Passed | undefined;
  // No label lifts the limit for the whole repository, so it is looked at first.
  const check = async (): Promise<Passed | undefined> => {
    const repo = passedLimit(usage, repoOnly);
    if (repo || override?.granted) return repo;
    const branch = passedLimit(usage, limits);
    if (!branch || !input.override) return branch;
    override ??= await input.override().catch((e: unknown) => ({ granted: false, note: `The override could not be checked: ${(e as Error).message}` }));
    if (!override.granted) return branch;
    lifted = branch;
    return undefined;
  };

  let over = await check();
  const ordered = [...onBranch, ...runs.filter((r) => !isMine(r))];
  let budget = input.maxJobRequests ?? DEFAULT_JOB_REQUESTS;
  const chosen = budget === 0;
  let counted = 0;
  let stopped: string | undefined;
  let gap: Gap | undefined;
  const guessed = new Set<string>();
  const takePage = (): boolean => {
    if (gh.rateLimitRemaining <= RATE_LIMIT_RESERVE) stopped = 'Near the GitHub API rate limit.';
    else if (budget === 0) stopped = chosen ? 'max-job-requests is 0, so no jobs were read.' : 'Job request budget reached.';
    else {
      budget--;
      return true;
    }
    return false;
  };

  // Check the cost and quota after each page, before another request can fail.
  for (const run of ordered) {
    if (over || stopped) break;
    if (billsNothing(run)) {
      counted++;
      continue;
    }
    for (let page = 1; !over && takePage(); page++) {
      const result = await gh.jobPage(run.id, page).catch((error: unknown) => {
        gap = jobsGap(error);
        stopped = 'GitHub could not return all jobs.';
      });
      if (!result) break;
      const { jobs, more } = result;
      let spent = 0;
      for (const job of jobs) {
        const bill = billJob(job, input.publicRepo, now);
        spent += bill.usd;
        if (bill.minutes > 0 && priceRunner(job.labels).guessed) guessed.add(job.labels.join(', '));
      }
      usage.repoUsd += spent;
      if (isMine(run)) usage.branchUsd += spent;
      over = await check();
      if (!more) {
        counted++;
        break;
      }
    }
  }

  const short = counted < runs.length;
  const partial = short || truncated
    ? [
        short ? (stopped ?? 'Counting stopped at the first limit.') : '',
        `Counted ${counted} of ${runs.length} runs in full.`,
        truncated ? 'GitHub lists at most 1,000 runs, so older ones may be missing.' : '',
        'Costs are lower bounds.',
      ].filter(Boolean).join(' ')
    : undefined;
  // A limit passed on part of the history is passed for certain. Otherwise a short count is a gap, unless asked for.
  if (!gap && partial && !over && !chosen) gap = { kind: 'incomplete', detail: partial };
  return { usage, over, override, lifted, partial, gap, guessed: [...guessed].sort(), limits };
}
