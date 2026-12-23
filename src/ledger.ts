import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
  usd: number;
  jobs: number;
  /** "claude-code", "cursor" and so on, or "person". */
  by: string;
}
export type Entry = PushEntry | { type: 'reset'; at: number };

/** The pushes made from this clone, kept inside `.git` so they never reach the repository. */
export class Ledger {
  readonly dir: string;
  constructor(dir: string) {
    this.dir = dir;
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
    writeFileSync(`${path}.tmp`, entries.map((e) => `${JSON.stringify(e)}\n`).join(''));
    renameSync(`${path}.tmp`, path);
  }

  /** Pushes that count towards the limits: the last 24 hours, starting again after a reset. */
  recent(now: number): PushEntry[] {
    const entries = this.read();
    const reset = Math.max(0, ...entries.filter((e) => e.type === 'reset').map((e) => e.at));
    return entries.filter((e): e is PushEntry => e.type === 'push' && e.at > now - DAY && e.at > reset);
  }

  /** Run `fn` while no other push from this clone is being checked. */
  async locked<T>(fn: () => T): Promise<T> {
    mkdirSync(this.dir, { recursive: true });
    const lock = join(this.dir, 'lock');
    for (;;) {
      try {
        closeSync(openSync(lock, 'wx'));
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
        try {
          if (Date.now() - statSync(lock).mtimeMs > STALE_LOCK) rmSync(lock, { force: true });
        } catch {
          // The other push finished between the two calls.
        }
        await new Promise((r) => setTimeout(r, 25));
      }
    }
    try {
      return fn();
    } finally {
      rmSync(lock, { force: true });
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

export const withinHour = (e: PushEntry, now: number): boolean => e.at > now - HOUR;
