import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { CommitFacts } from '@pushfuse/core/attribution';
import type { PushScenario } from './triggers.ts';

function gitOutput(cwd: string, args: string[], env = process.env, input?: string): string {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8', input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
}

export function git(cwd: string, ...args: string[]): string {
  return gitOutput(cwd, args).trim();
}

export function tryGit(cwd: string, ...args: string[]): string | undefined {
  try {
    return git(cwd, ...args);
  } catch {
    return undefined;
  }
}

export const repoRoot = (cwd: string): string => tryGit(cwd, 'rev-parse', '--show-toplevel') ?? cwd;

/** Shared by every worktree, so agents working side by side draw on one budget. */
export const stateDir = (cwd: string): string => resolve(cwd, git(cwd, 'rev-parse', '--git-common-dir'), 'pushfuse');

export function defaultBranch(cwd: string, remote = 'origin'): string {
  const head = tryGit(cwd, 'symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`);
  if (head) return head.slice(remote.length + 1);
  for (const name of ['main', 'master']) if (tryGit(cwd, 'rev-parse', '--verify', '-q', `refs/remotes/${remote}/${name}`)) return name;
  for (const name of ['main', 'master']) if (tryGit(cwd, 'rev-parse', '--verify', '-q', `refs/heads/${name}`)) return name;
  return 'main';
}

/** Read committed paths verbatim, without fetching missing objects in a partial clone. */
function changedFiles(cwd: string, range: string): string[] | undefined {
  try {
    const args = ['diff', '--no-ext-diff', '--name-only', '-z', range, '--'];
    const files = gitOutput(cwd, args, { ...process.env, GIT_NO_LAZY_FETCH: '1' }).split('\0').filter(Boolean);
    // GitHub only considers the first 300 files. Beyond that, keep all path filters open.
    return files.length <= 300 ? files : undefined;
  } catch {
    return undefined;
  }
}

/** A push compares two tips. A pull request includes everything since the merge base. */
export function pushScenario(
  cwd: string,
  remote: string,
  base: string,
  { branch, tag, from, to }: { branch?: string; tag?: string; from?: string; to: string },
): PushScenario {
  const pullRequest = tag === undefined && branch !== base;
  return {
    branch: branch ?? base,
    tag,
    defaultBranch: base,
    pullRequest,
    files: from ? changedFiles(cwd, `${from}..${to}`) : undefined,
    prFiles: pullRequest ? changedFiles(cwd, `refs/remotes/${remote}/${base}...${to}`) : undefined,
  };
}

/** How many of the commits a push adds are read for who wrote them, newest first. */
const MAX_COMMITS = 50;

/**
 * The authors' addresses and the messages of the commits a push brings in: those on neither the branch's tip at the
 * remote, `from`, nor any branch of any remote this clone knows. So the commits that a merge or a rebase takes from
 * main, which an earlier push brought in, are not read again, and neither are those on another remote, such as the
 * one a fork was made from. With nothing to compare with, as in a new clone's first push to a URL, nothing tells which
 * commits are new, so none are read. Authors' names are never read, and a partial clone fetches nothing for this.
 */
export function pushedCommits(cwd: string, to: string, from?: string): CommitFacts[] {
  // Each commit once, as many branches are often at the same one.
  const remoteTips = [...new Set((tryGit(cwd, 'for-each-ref', '--format=%(objectname)', 'refs/remotes/') ?? '').split('\n').filter(Boolean))];
  const log = (known: string[]): CommitFacts[] | undefined => {
    let out: string;
    try {
      // The commits to leave out go in on stdin, as there can be more branches than a command line holds.
      // A signature would come before the author's address, so it is never shown.
      const args = ['log', '-z', '--no-show-signature', `--max-count=${MAX_COMMITS}`, '--format=%ae%n%B', '--stdin', to, '--'];
      out = gitOutput(cwd, args, { ...process.env, GIT_NO_LAZY_FETCH: '1' }, known.map((ref) => `^${ref}\n`).join(''));
    } catch {
      return undefined;
    }
    return out
      .split('\0')
      .filter(Boolean)
      .map((record) => {
        const newline = record.indexOf('\n');
        return newline < 0 ? { authorEmail: record } : { authorEmail: record.slice(0, newline), message: record.slice(newline + 1) };
      });
  };
  // This clone may not have `from`, when someone else pushed it.
  return (from ? log([from, ...remoteTips]) : undefined) ?? (remoteTips.length > 0 ? log(remoteTips) : undefined) ?? [];
}

/** "owner/name" from a GitHub remote URL. */
export function parseSlug(url: string): string | undefined {
  return /[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1];
}

export const originSlug = (cwd: string): string | undefined => parseSlug(tryGit(cwd, 'remote', 'get-url', 'origin') ?? '');
