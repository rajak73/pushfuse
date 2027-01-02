import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Attribution, PUSH_EVIDENCE, UNKNOWN, parseAttribution } from '@pushfuse/core/attribution';
import type { Durations } from './estimate.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const TAGS = '(tags)';
const KEEP = 7 * DAY;
const STALE_LOCK = 10_000;

export interface PushEntry {
  type: 'push';
  /** Milliseconds since 1970. */
  at: number;
  /** Branch name. Every tag counts under one name, TAGS. */
  branch: string;
  /** The full ref, which tells two tags on one commit apart. */
  ref: string;
  sha: string;
  /** Estimated, with the price list in `prices`. */
  usd: number;
  jobs: number;
  /** Which agent the push is for, and what shows it. Missing in pushes counted by pushfuse 1.3 and earlier. */
  agent?: Attribution;
  /**
   * The agent's id, or "unknown", for pushfuse 1.3 and earlier, which show it in status. They wrote "claude-code",
   * "cursor" and so on, or "person" for a shell with none of the variables they knew.
   */
  by: string;
  /** The version of the price list `usd` was worked out with. Missing in pushes checked before there were versions. */
  prices?: string;
}
export type Entry = PushEntry | { type: 'reset'; at: number };

/** The pushes made from this clone, kept inside `.git` so they never reach the repository. */
export class Ledger {
  readonly dir: string;
  /** A lock older than this belongs to a push check that died, and may be taken over. */
  private readonly staleLock: number;
  constructor(dir: string, options: { staleLockMs?: number } = {}) {
    this.dir = dir;
    this.staleLock = options.staleLockMs ?? STALE_LOCK;
  }

  read(): Entry[] {
    let text: string;
    try {
      text = readFileSync(join(this.dir, 'ledger.jsonl'), 'utf8');
    } catch {
      return [];
    }
    return text.split('\n').flatMap((line) => {
      try {
        return line ? [JSON.parse(line) as Entry] : [];
      } catch {
        return [];
      }
    });
  }

  append(entry: Entry): void {
    const entries = [...this.read().filter((e) => e.at > entry.at - KEEP), entry];
    const path = join(this.dir, 'ledger.jsonl');
    // A name of its own, so two writers can never rename each other's half-written file into place.
    const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
      writeFileSync(tmp, entries.map((e) => `${JSON.stringify(e)}\n`).join(''));
      renameSync(tmp, path);
    } finally {
      rmSync(tmp, { force: true });
    }
  }

  /** Pushes that count towards the limits: the last 24 hours, starting again after a reset. */
  recent(now: number): PushEntry[] {
    const entries = this.read();
    const reset = Math.max(0, ...entries.filter((e) => e.type === 'reset').map((e) => e.at));
    return entries.filter((e): e is PushEntry => e.type === 'push' && e.at > now - DAY && e.at > reset);
  }

  /**
   * Run `fn` while no other push from this clone is being checked. The lock file holds a token of its own,
   * so a check only ever removes the lock it took. Taking over a stale lock needs a second lock first, so
   * two waiters can never both decide it is stale and remove the lock one of them has just taken.
   */
  async locked<T>(fn: () => T): Promise<T> {
    mkdirSync(this.dir, { recursive: true });
    const lock = join(this.dir, 'lock');
    const token = `${process.pid} ${randomUUID()}`;
    while (!create(lock, token)) {
      this.breakIfStale(lock);
      await new Promise((r) => setTimeout(r, 25));
    }
    try {
      return fn();
    } finally {
      // Another check may have taken the lock over, if this one took longer than staleLockMs. Leave that one alone.
      if (contents(lock) === token) rmSync(lock, { force: true });
    }
  }

  private breakIfStale(lock: string): void {
    const breaker = `${lock}.break`;
    if (!create(breaker, String(process.pid))) {
      // A waiter that died while breaking leaves this behind. It is held for an instant, so a stale one is dead.
      if (age(breaker) > this.staleLock) rmSync(breaker, { force: true });
      return;
    }
    try {
      if (age(lock) > this.staleLock) rmSync(lock, { force: true });
    } finally {
      rmSync(breaker, { force: true });
    }
  }

  durations(): Durations {
    const path = join(this.dir, 'durations.json');
    try {
      return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Durations) : {};
    } catch {
      return {};
    }
  }

  saveDurations(d: Durations): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join(this.dir, 'durations.json'), JSON.stringify(d, null, 1));
  }
}

export const withinHour = (e: Pick<PushEntry, 'at'>, now: number): boolean => e.at > now - HOUR;

/**
 * Which agent a counted push is for, worked out again from the evidence it was counted with, so a line edited by
 * hand says only what its evidence shows. Undefined for a push counted by pushfuse 1.3 or earlier, which kept none.
 */
export const attributionOf = (e: PushEntry): Attribution | undefined => parseAttribution(e.agent, PUSH_EVIDENCE);

/** The names pushfuse 1.3 and earlier wrote in `by` for the agent the shell's variables showed, and their ids now. */
const OLDER_NAMES: ReadonlyMap<unknown, string> = new Map([
  ['claude-code', 'claude'],
  ['cursor', 'cursor'],
  ['codex', 'codex'],
  ['gemini-cli', 'gemini'],
  ['opencode', 'opencode'],
  ['agent', UNKNOWN],
]);

/**
 * The agent a push counted by pushfuse 1.3 or earlier was for, as it recorded it: an agent's id, UNKNOWN for a shell
 * that showed an agent with no name, or undefined for one that showed none, which it wrote as "person".
 */
export const olderAgent = (e: PushEntry): string | undefined => OLDER_NAMES.get(e.by);

/** Create the file with this content, or return false when it is already there. */
function create(path: string, content: string): boolean {
  let fd: number;
  try {
    fd = openSync(path, 'wx');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw e;
  }
  try {
    writeFileSync(fd, content);
  } finally {
    closeSync(fd);
  }
  return true;
}

function contents(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

/** Milliseconds since the file last changed, or 0 when it is gone, because then there is nothing to break. */
function age(path: string): number {
  try {
    return Date.now() - statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}
