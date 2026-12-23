import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 }).trim();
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

/** "owner/name" from a GitHub remote URL. */
export function parseSlug(url: string): string | undefined {
  return /[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1];
}

export const originSlug = (cwd: string): string | undefined => parseSlug(tryGit(cwd, 'remote', 'get-url', 'origin') ?? '');
