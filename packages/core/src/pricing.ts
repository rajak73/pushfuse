/**
 * The price list every dollar figure is worked out with: GitHub-hosted runner prices in USD per minute, as
 * https://docs.github.com/en/billing/reference/actions-runner-pricing gave them on the day in `version`.
 * Any change to a price below needs a new version, and every cost that pushfuse stores or prints names the
 * version it used.
 */
export const PRICE_LIST = { version: '2026-12-30' } as const;

const LINUX_X64: Record<number, number> = { 1: 0.002, 2: 0.006, 4: 0.012, 8: 0.022, 16: 0.042, 32: 0.082, 64: 0.162, 96: 0.252 };
const LINUX_ARM: Record<number, number> = { 2: 0.005, 4: 0.008, 8: 0.014, 16: 0.026, 32: 0.05, 64: 0.098 };
const WINDOWS_X64: Record<number, number> = { 2: 0.01, 4: 0.022, 8: 0.042, 16: 0.082, 32: 0.162, 64: 0.322, 96: 0.552 };
const WINDOWS_ARM: Record<number, number> = { 2: 0.008, 4: 0.014, 8: 0.026, 16: 0.05, 32: 0.098, 64: 0.194 };

const GPU_4_CORE = { linux: 0.052, windows: 0.102 };

export interface Runner {
  /** Label as written in the workflow, for example "ubuntu-latest". */
  label: string;
  /** True for GitHub-hosted macOS runners, regardless of size or price. */
  macos: boolean;
  usdPerMinute: number;
  /** Longest a job may run on this runner when the workflow sets no limit. */
  defaultTimeout: number;
  /** Standard runners are free in public repositories. Larger ones never are. */
  standard: boolean;
  /** Self-hosted, or rented from a company other than GitHub, so GitHub does not bill it. */
  selfHosted: boolean;
  /** True when the label is not one we know, so the price is a guess. */
  guessed: boolean;
}

const HOSTED_DEFAULT_TIMEOUT = 360;
const SLIM_TIMEOUT = 15;

/** Work out what a `runs-on` value costs. Unknown labels are priced as 2-core Linux, marked as a guess, and never free. */
export function priceRunner(labels: string[]): Runner {
  const label = labels.join(', ') || 'unknown';
  const all = labels.map((l) => l.toLowerCase());
  const base = { label, macos: false, defaultTimeout: HOSTED_DEFAULT_TIMEOUT, standard: true, selfHosted: false, guessed: false };

  const otherHost = all.some((x) => /^(depot|namespace|nscloud|blacksmith|buildjet|warp)-/.test(x));
  if (all.includes('self-hosted') || otherHost) return { ...base, usdPerMinute: 0, standard: false, selfHosted: true };

  // GPU runners come in one size. Like other user-named larger runners, their price is a guess.
  if (all.some((x) => x.includes('gpu'))) {
    const os = all.some((x) => x.includes('windows')) ? 'windows' : 'linux';
    return { ...base, usdPerMinute: GPU_4_CORE[os], standard: false, guessed: true };
  }

  const l = all.find((x) => /ubuntu|linux|windows|macos/.test(x)) ?? all[0] ?? '';
  if (l === 'ubuntu-slim') return { ...base, usdPerMinute: 0.002, defaultTimeout: SLIM_TIMEOUT };

  if (/^macos-/.test(l)) {
    if (/xlarge$/.test(l)) return { ...base, macos: true, usdPerMinute: 0.102, standard: false };
    if (/large$/.test(l)) return { ...base, macos: true, usdPerMinute: 0.077, standard: false };
    return { ...base, macos: true, usdPerMinute: 0.062 };
  }

  if (/^ubuntu-(latest|\d\d\.\d\d)$/.test(l)) return { ...base, usdPerMinute: 0.006 };
  if (/^ubuntu-\d\d\.\d\d-arm$/.test(l)) return { ...base, usdPerMinute: 0.005 };
  if (/^windows-(latest|20\d\d)$/.test(l)) return { ...base, usdPerMinute: 0.01 };
  // The standard 2-core Windows ARM runner costs $0.010 a minute on the price list, more than the 2-core Windows
  // ARM larger runner at $0.008 in WINDOWS_ARM. Both figures are GitHub's own, so the difference is not a mistake.
  if (/^windows-\d\d-arm$/.test(l)) return { ...base, usdPerMinute: 0.01 };

  // Larger runners have names chosen by the organisation, usually with the core count in them.
  const cores = Number(/(\d+)[-_ ]?(?:v?cpus?|cores?)\b/.exec(l)?.[1] ?? 0);
  if (cores) {
    const arm = /arm/.test(l);
    const table = /windows/.test(l) ? (arm ? WINDOWS_ARM : WINDOWS_X64) : arm ? LINUX_ARM : LINUX_X64;
    const usd = table[cores];
    if (usd !== undefined) return { ...base, usdPerMinute: usd, standard: false, guessed: true };
  }
  // A name we do not know is a larger runner or one GitHub does not host, never a standard runner, because
  // GitHub names those itself. Price it as the smallest paid runner and say it is a guess, and never as free
  // in a public repository, where only standard runners cost nothing. Jobs that name self-hosted cost $0 above.
  return { ...base, usdPerMinute: /windows/.test(l) ? 0.01 : 0.006, standard: false, guessed: true };
}

/** GitHub rounds every job up to a whole minute. */
export const billedMinutes = (minutes: number): number => (minutes <= 0 ? 0 : Math.max(1, Math.ceil(minutes)));
