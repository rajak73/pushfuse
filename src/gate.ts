import type { Config } from './config.ts';
import { type GitHub, billJob } from './github.ts';
import { type Usage, overLimit } from './limits.ts';
import { branchKey } from './report.ts';

const HOUR = 3_600_000;

export interface GateInput {
  branch: string;
  /** "owner/name" the branch lives in, which differs for forks. */
  headRepository: string;
  /** Commit this run was started for. */
  sha: string;
  limits: Config['limits'];
  defaultBranch?: string;
  publicRepo: boolean;
  now?: number;
}

export interface GateResult {
  usage: Usage;
  reason?: string;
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
  for (let i = 0; i < ordered.length && !reason; i += 10) {
    const batch = ordered.slice(i, i + 10);
    const jobs = await Promise.all(batch.map((r) => gh.jobs(r.id)));
    batch.forEach((run, n) => {
      const spent = jobs[n]!.reduce((s, j) => s + billJob(j, input.publicRepo, now).usd, 0);
      usage.repoUsd += spent;
      if (branchKey(run).toLowerCase() === mine) usage.branchUsd += spent;
    });
    reason = check();
  }
  return { usage, reason, limits };
}
