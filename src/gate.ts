import type { Config } from './config.ts';
import { type GitHub, billJob } from './github.ts';
import { type Usage, overLimit } from './limits.ts';
import { branchKey } from './report.ts';

const HOUR = 3_600_000;
const RATE_LIMIT_RESERVE = 200;
export const DEFAULT_JOB_REQUESTS = 100;

export interface GateInput {
  branch: string;
  /** "owner/name" the branch lives in, which differs for forks. */
  headRepository: string;
  /** Commit this run was started for. */
  sha: string;
  limits: Config['limits'];
  defaultBranch?: string;
  publicRepo: boolean;
  maxJobRequests?: number;
  now?: number;
}

export interface GateResult {
  usage: Usage;
  reason?: string;
  /** Why the costs are lower bounds, if not all runs were counted. */
  partial?: string;
  /** A job request failed. Keep the totals and warn without blocking the build. */
  warning?: string;
  /** The limits that applied, which are fewer on the default branch. */
  limits: Config['limits'];
}

/**
 * Check what the branch and the repository really used, from GitHub's own run history.
 * Cheap checks come first, and reading stops as soon as a limit is passed.
 */
export async function gate(gh: GitHub, input: GateInput): Promise<GateResult> {
  const now = input.now ?? Date.now();
  // A busy team merges to the default branch all day, so only the limit for the whole repository counts there.
  const onDefault = input.branch === input.defaultBranch;
  const limits = onDefault ? { ...input.limits, pushesPerHour: Infinity, usdPerBranchPerDay: Infinity } : input.limits;
  const runs = await gh.runsSince(new Date(now - 24 * HOUR));
  const mine = `${input.headRepository}:${input.branch}`.toLowerCase();
  const onBranch = runs.filter((r) => branchKey(r).toLowerCase() === mine);

  const shas = new Set(onBranch.filter((r) => Date.parse(r.created_at) > now - HOUR).map((r) => r.head_sha));
  shas.add(input.sha);
  const usage: Usage = { branchPushesLastHour: shas.size, branchUsd: 0, repoUsd: 0 };
  const check = (): string | undefined => overLimit(usage, limits);

  let reason = check();
  const ordered = [...onBranch, ...runs.filter((r) => !onBranch.includes(r))];
  let budget = input.maxJobRequests ?? DEFAULT_JOB_REQUESTS;
  let counted = 0;
  let stopped: string | undefined;
  let warning: string | undefined;
  const takePage = (): boolean => {
    if (gh.rateLimitRemaining <= RATE_LIMIT_RESERVE) stopped = 'Near the GitHub API rate limit.';
    else if (budget === 0) stopped = 'Job request budget reached.';
    else {
      budget--;
      return true;
    }
    return false;
  };

  // Check the cost and quota after each page, before another request can fail.
  for (const run of ordered) {
    if (reason || stopped) break;
    for (let page = 1; !reason && takePage(); page++) {
      const result = await gh.jobPage(run.id, page).catch((error: Error) => {
        warning = error.message;
        stopped = 'GitHub could not return all jobs.';
      });
      if (!result) break;
      const { jobs, more } = result;
      const spent = jobs.reduce((s, j) => s + billJob(j, input.publicRepo, now).usd, 0);
      usage.repoUsd += spent;
      if (branchKey(run).toLowerCase() === mine) usage.branchUsd += spent;
      reason = check();
      if (!more) {
        counted++;
        break;
      }
    }
  }

  const partial = counted < runs.length
    ? `${stopped ?? 'Counting stopped at the first limit.'} Counted ${counted} of ${runs.length} runs in full. Costs are lower bounds.`
    : undefined;
  return { usage, reason, limits, partial, warning };
}
