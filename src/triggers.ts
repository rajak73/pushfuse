/** GitHub's filter patterns: `*` stops at a slash, `**` does not, `?` and `+` apply to the character before. */
export function globToRegExp(pattern: string): RegExp {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === '*') {
      if (pattern[i + 1] === '*') {
        i++;
        if (pattern[i + 1] === '/') {
          i++;
          out += '(?:.*/)?';
        } else out += '.*';
      } else out += '[^/]*';
    } else if (c === '?' || c === '+') out += out ? c : `\\${c}`;
    else if (c === '[') {
      const end = pattern.indexOf(']', i);
      if (end < 0) out += '\\[';
      else {
        out += pattern.slice(i, end + 1);
        i = end;
      }
    } else if (c === '\\' && i + 1 < pattern.length) out += `\\${pattern[++i]}`;
    else out += c.replace(/[.^$(){}|\\/]/g, '\\$&');
  }
  return new RegExp(`^${out}$`);
}

/** Patterns apply in order, and a leading `!` takes back an earlier match. */
export function matchesFilter(patterns: string[], value: string): boolean {
  let hit = false;
  for (const p of patterns) {
    if (p.startsWith('!')) {
      if (hit && globToRegExp(p.slice(1)).test(value)) hit = false;
    } else if (globToRegExp(p).test(value)) hit = true;
  }
  return hit;
}

/** What is happening in git that may start workflows. */
export interface PushScenario {
  branch: string;
  /** Set when a tag is pushed and not a branch. */
  tag?: string;
  defaultBranch: string;
  /** Whether a pull request from this branch is open, which adds a `pull_request` event. */
  pullRequest: boolean;
  /** Files this push changes. Leave out when not known, and path filters count as matching. */
  files?: string[];
  /** Files the whole pull request changes, which is what path filters look at for pull requests. */
  prFiles?: string[];
}

export type EventName = 'push' | 'pull_request' | 'pull_request_target' | 'workflow_run' | 'workflow_call';

const list = (v: unknown): string[] => (v === undefined || v === null ? [] : (Array.isArray(v) ? v : [v]).map(String));

/** Turn the three ways to write `on:` into one map. */
export function normaliseOn(on: unknown): Record<string, Record<string, unknown>> {
  if (typeof on === 'string') return { [on]: {} };
  if (Array.isArray(on)) return Object.fromEntries(on.map((e) => [String(e), {}]));
  if (on && typeof on === 'object') {
    return Object.fromEntries(
      Object.entries(on).map(([k, v]) => [k, v && typeof v === 'object' ? (v as Record<string, unknown>) : {}]),
    );
  }
  return {};
}

function pathsAllow(filter: Record<string, unknown>, files: string[] | undefined): boolean {
  if (!files || files.length === 0) return true;
  if (filter.paths !== undefined) return files.some((f) => matchesFilter(list(filter.paths), f));
  if (filter['paths-ignore'] !== undefined) return !files.every((f) => matchesFilter(list(filter['paths-ignore']), f));
  return true;
}

export function branchAllows(filter: Record<string, unknown>, branch: string): boolean {
  if (filter.branches !== undefined) return matchesFilter(list(filter.branches), branch);
  if (filter['branches-ignore'] !== undefined) return !matchesFilter(list(filter['branches-ignore']), branch);
  return true;
}

/** Path filters do not apply to tags. With only a branch filter, tags start nothing. */
function tagAllows(filter: Record<string, unknown>, tag: string): boolean {
  if (filter.tags !== undefined) return matchesFilter(list(filter.tags), tag);
  if (filter['tags-ignore'] !== undefined) return !matchesFilter(list(filter['tags-ignore']), tag);
  return filter.branches === undefined && filter['branches-ignore'] === undefined;
}

/** Whether a push to a branch other than the main one, or a pull request, can start this workflow. */
export function startsOnBranches(on: unknown): boolean {
  const { push, pull_request: pr } = normaliseOn(on);
  if (pr) return true;
  if (!push) return false;
  if (push.branches === undefined) return push['branches-ignore'] !== undefined || (push.tags === undefined && push['tags-ignore'] === undefined);
  return !list(push.branches).every((b) => b === 'main' || b === 'master');
}

/** Which events of this workflow a push sets off. */
export function eventsFor(on: unknown, s: PushScenario): EventName[] {
  const events = normaliseOn(on);
  const out: EventName[] = [];

  const push = events.push;
  if (s.tag !== undefined) return push && tagAllows(push, s.tag) ? ['push'] : [];
  if (push) {
    const branchFilter = push.branches !== undefined || push['branches-ignore'] !== undefined;
    const tagsOnly = !branchFilter && (push.tags !== undefined || push['tags-ignore'] !== undefined);
    if (!tagsOnly && branchAllows(push, s.branch) && pathsAllow(push, s.files)) out.push('push');
  }
  if (s.pullRequest && s.branch !== s.defaultBranch) {
    for (const name of ['pull_request', 'pull_request_target'] as const) {
      const pr = events[name];
      if (!pr) continue;
      const synced = pr.types === undefined || list(pr.types).includes('synchronize');
      if (synced && branchAllows(pr, s.defaultBranch) && pathsAllow(pr, s.prFiles)) out.push(name);
    }
  }
  return out;
}

/** How many times a day a cron line fires, reading the minute and hour fields only. */
export function runsPerDay(cron: string): number {
  const [minute, hour] = cron.trim().split(/\s+/);
  const count = (field: string | undefined, size: number): number => {
    const hits = new Set<number>();
    for (const part of (field ?? '*').split(',')) {
      const [range = '*', step] = part.split('/');
      const [from, to] = range === '*' ? [0, size - 1] : range.split('-').map(Number);
      const last = to ?? (step ? size - 1 : from!);
      for (let i = from!; i <= last; i += Number(step ?? 1) || 1) hits.add(i);
    }
    return hits.size;
  };
  return count(minute, 60) * count(hour, 24);
}
