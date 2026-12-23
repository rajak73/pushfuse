import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

export const CONFIG_FILE = '.pushfuse.yml';

export interface Config {
  limits: {
    /** Pushes to one branch in an hour. */
    pushesPerHour: number;
    /** Dollars one branch may use in 24 hours. */
    usdPerBranchPerDay: number;
    /** Dollars the whole repository may use in 24 hours. */
    usdPerDay: number;
  };
  /** Minutes to assume for a job that has not been measured. */
  assumeMinutes: number;
  /** Apply the push hook only when a coding agent is pushing. */
  onlyAgents: boolean;
  /** Standard runners are free in public repositories. */
  publicRepo: boolean;
}

export const DEFAULTS: Config = {
  limits: { pushesPerHour: 10, usdPerBranchPerDay: 20, usdPerDay: 50 },
  assumeMinutes: 5,
  onlyAgents: false,
  publicRepo: false,
};

/** Something the person wrote is wrong, as opposed to something we could not reach. */
export class ConfigError extends Error {}

const KEYS = ['limits', 'assume-minutes', 'only-agents', 'public-repo'];
const LIMIT_KEYS = ['pushes-per-hour', 'usd-per-branch-per-day', 'usd-per-day'];

/** Read the config. A typo is an error, because a limit that is silently ignored is worse than none. */
export function parseConfig(text: string): Config {
  const raw: unknown = parse(text) ?? {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new ConfigError(`${CONFIG_FILE} should be a list of settings`);
  const top = raw as Record<string, unknown>;
  const limits = (top.limits ?? {}) as Record<string, unknown>;
  const unknown = [
    ...Object.keys(top).filter((k) => !KEYS.includes(k)),
    ...Object.keys(limits).filter((k) => !LIMIT_KEYS.includes(k)).map((k) => `limits.${k}`),
  ];
  if (unknown.length) throw new ConfigError(`${CONFIG_FILE} has unknown settings: ${unknown.join(', ')}`);

  const num = (from: Record<string, unknown>, key: string, fallback: number): number => {
    const v = from[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'number' || !(v >= 0)) throw new ConfigError(`${CONFIG_FILE}: ${key} should be a number, 0 or more`);
    return v;
  };
  const bool = (key: string, fallback: boolean): boolean => {
    const v = top[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'boolean') throw new ConfigError(`${CONFIG_FILE}: ${key} should be true or false`);
    return v;
  };
  return {
    limits: {
      pushesPerHour: num(limits, 'pushes-per-hour', DEFAULTS.limits.pushesPerHour),
      usdPerBranchPerDay: num(limits, 'usd-per-branch-per-day', DEFAULTS.limits.usdPerBranchPerDay),
      usdPerDay: num(limits, 'usd-per-day', DEFAULTS.limits.usdPerDay),
    },
    assumeMinutes: num(top, 'assume-minutes', DEFAULTS.assumeMinutes),
    onlyAgents: bool('only-agents', DEFAULTS.onlyAgents),
    publicRepo: bool('public-repo', DEFAULTS.publicRepo),
  };
}

export function loadConfig(root: string): Config {
  let text: string;
  try {
    text = readFileSync(join(root, CONFIG_FILE), 'utf8');
  } catch {
    return DEFAULTS;
  }
  return parseConfig(text);
}
