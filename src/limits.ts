import type { Config } from './config.ts';

/**
 * What was used, to compare with the limits. The hook adds its estimate for the push it checks to both dollar
 * figures. The action cannot know what the jobs of this push will cost before they run, so its dollars are what
 * GitHub has billed so far, with jobs that are still running billed up to now.
 */
export interface Usage {
  /** Pushes to this branch in the last hour, counting the one being checked. */
  branchPushesLastHour: number;
  /** Dollars this branch used in the last 24 hours. */
  branchUsd: number;
  /** Dollars the repository used in the last 24 hours. */
  repoUsd: number;
}

export const usd = (n: number): string => (n > 0 && n < 0.01 ? '<$0.01' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/** A limit that was passed. Branch limits can be lifted for one pull request, the one for the repository cannot. */
export interface Passed {
  reason: string;
  scope: 'branch' | 'repo';
}

/** Which limit the usage passes, checked in this order, or nothing when every limit holds. */
export function passedLimit(u: Usage, limits: Config['limits']): Passed | undefined {
  if (u.branchPushesLastHour > limits.pushesPerHour) {
    return { scope: 'branch', reason: `this would be push ${u.branchPushesLastHour} to the branch in an hour, and the limit is ${limits.pushesPerHour}` };
  }
  if (u.branchUsd > limits.usdPerBranchPerDay) {
    return { scope: 'branch', reason: `this branch would reach ${usd(u.branchUsd)} in 24 hours, and the limit is ${usd(limits.usdPerBranchPerDay)}` };
  }
  if (u.repoUsd > limits.usdPerDay) {
    return { scope: 'repo', reason: `this repository would reach ${usd(u.repoUsd)} in 24 hours, and the limit is ${usd(limits.usdPerDay)}` };
  }
  return undefined;
}

/** Returns why the fuse blows, or nothing when every limit holds. */
export const overLimit = (u: Usage, limits: Config['limits']): string | undefined => passedLimit(u, limits)?.reason;
