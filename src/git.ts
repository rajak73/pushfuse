import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { PushScenario } from './triggers.ts';

function gitOutput(cwd: string, args: string[], env = process.env): string {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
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

/** "owner/name" from a GitHub remote URL. */
export function parseSlug(url: string): string | undefined {
  return /[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1];
}

export const originSlug = (cwd: string): string | undefined => parseSlug(tryGit(cwd, 'remote', 'get-url', 'origin') ?? '');
