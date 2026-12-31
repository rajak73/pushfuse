import type { Config } from './config.ts';

export interface Usage {
  /** Pushes to this branch in the last hour, counting the one being checked. */
  branchPushesLastHour: number;
  /** Dollars this branch used in the last 24 hours, counting the push being checked. */
  branchUsd: number;
  /** Dollars the repository used in the last 24 hours, counting the push being checked. */
  repoUsd: number;
}

export const usd = (n: number): string => (n > 0 && n < 0.01 ? '<$0.01' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/** Returns why the fuse blows, or nothing when every limit holds. */
export function overLimit(u: Usage, limits: Config['limits']): string | undefined {
  if (u.branchPushesLastHour > limits.pushesPerHour) {
    return `this would be push ${u.branchPushesLastHour} to the branch in an hour, and the limit is ${limits.pushesPerHour}`;
  }
  if (u.branchUsd > limits.usdPerBranchPerDay) {
    return `this branch would reach ${usd(u.branchUsd)} in 24 hours, and the limit is ${usd(limits.usdPerBranchPerDay)}`;
  }
  if (u.repoUsd > limits.usdPerDay) {
    return `this repository would reach ${usd(u.repoUsd)} in 24 hours, and the limit is ${usd(limits.usdPerDay)}`;
  }
  return undefined;
}
