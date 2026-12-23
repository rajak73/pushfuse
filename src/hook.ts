import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { type Config, loadConfig } from './config.ts';
import { expectedCost } from './estimate.ts';
import { defaultBranch, git, originSlug, repoRoot, stateDir, tryGit } from './git.ts';
import { Ledger, type PushEntry, TAGS, withinHour } from './ledger.ts';
import { overLimit, usd } from './limits.ts';
import { jobsForPush, loadRepo } from './workflow.ts';

const MARK = '# installed by pushfuse';
const ZERO = /^0+$/;
const SKIP_CI = /\[(skip ci|ci skip|no ci|skip actions|actions skip)\]|^skip-checks:\s*true$/im;

/** Environment variables that coding agents set in the shells they open. */
const AGENTS: [variable: string, name: string][] = [
  ['CLAUDECODE', 'claude-code'],
  ['CURSOR_AGENT', 'cursor'],
  ['CODEX_THREAD_ID', 'codex'],
  ['CODEX_SANDBOX', 'codex'],
  ['CODEX_CI', 'codex'],
  ['GEMINI_CLI', 'gemini-cli'],
  ['OPENCODE', 'opencode'],
  ['PUSHFUSE_AGENT', 'agent'],
];

export const detectAgent = (env: NodeJS.ProcessEnv): string | undefined => AGENTS.find(([v]) => env[v])?.[1];

export function hookPath(cwd: string): string {
  return resolve(cwd, git(cwd, 'rev-parse', '--git-path', 'hooks'), 'pre-push');
}

const COMMAND = 'node "$(git rev-parse --git-common-dir)/pushfuse/pushfuse.mjs" pre-push "$@"';
const HOOK = `#!/bin/sh\n${MARK}\nexec ${COMMAND}\n`;

export type ArmResult = { ok: true; path: string } | { ok: false; path: string; line: string };

/** Install the push hook. Another tool's hook is never overwritten. */
export function arm(cwd: string, bundle: string): ArmResult {
  const dir = stateDir(cwd);
  mkdirSync(dir, { recursive: true });
  const copy = join(dir, 'pushfuse.mjs');
  if (resolve(bundle) !== copy) copyFileSync(bundle, copy);

  const path = hookPath(cwd);
  if (existsSync(path) && !readFileSync(path, 'utf8').includes(MARK)) {
    return { ok: false, path, line: `${COMMAND} || exit 1` };
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, HOOK);
  chmodSync(path, 0o755);
  return { ok: true, path };
}

export function disarm(cwd: string): boolean {
  const path = hookPath(cwd);
  if (!existsSync(path) || !readFileSync(path, 'utf8').includes(MARK)) return false;
  rmSync(path);
  return true;
}

export interface PushedRef {
  localSha: string;
  ref: string;
  branch?: string;
  tag?: string;
  remoteSha: string;
}

/** GitHub starts nothing for tags when more than three are pushed at once. */
const MAX_TAGS = 3;

/** Git sends one line per ref on stdin. Deleted branches and tags are left alone. */
export function parseRefs(stdin: string): PushedRef[] {
  const refs = stdin.split('\n').flatMap((line): PushedRef[] => {
    const [, localSha, ref, remoteSha] = line.trim().split(/\s+/);
    if (!localSha || !ref || !remoteSha || ZERO.test(localSha)) return [];
    const [, kind, name] = /^refs\/(heads|tags)\/(.+)$/.exec(ref) ?? [];
    return name ? [{ localSha, ref, [kind === 'tags' ? 'tag' : 'branch']: name, remoteSha }] : [];
  });
  return refs.filter((r) => r.tag !== undefined).length > MAX_TAGS ? refs.filter((r) => r.tag === undefined) : refs;
}

/** GitHub only looks at the first 300 files, so past that treat every path filter as matching. */
function changedFiles(cwd: string, range: string): string[] | undefined {
  const out = tryGit(cwd, 'diff', '--name-only', range);
  const files = out?.split('\n').filter(Boolean);
  return files && files.length <= 300 ? files : undefined;
}

export interface Verdict {
  allowed: boolean;
  message: string;
}

export interface PushCheck {
  cwd: string;
  remote: string;
  stdin: string;
  env: NodeJS.ProcessEnv;
  now?: number;
}

export async function checkPush({ cwd, remote, stdin, env, now = Date.now() }: PushCheck): Promise<Verdict> {
  const root = repoRoot(cwd);
  const config: Config = loadConfig(root);
  const agent = detectAgent(env);
  const refs = parseRefs(stdin);
  if (refs.length === 0 || (config.onlyAgents && !agent)) return { allowed: true, message: '' };

  const repo = loadRepo(root);
  const base = defaultBranch(cwd, remote);
  const ledger = new Ledger(stateDir(cwd));
  const durations = ledger.durations();
  const cost = { publicRepo: config.publicRepo, assumeMinutes: config.assumeMinutes, durations };

  const planned: PushEntry[] = refs.map((ref) => {
    const entry = { type: 'push' as const, at: now, branch: ref.branch ?? TAGS, ref: ref.ref, sha: ref.localSha, by: agent ?? 'person' };
    if (SKIP_CI.test(tryGit(cwd, 'log', '-1', '--format=%B', ref.localSha) ?? '')) return { ...entry, usd: 0, jobs: 0 };
    const jobs = jobsForPush(
      repo,
      {
        branch: ref.branch ?? base,
        tag: ref.tag,
        defaultBranch: base,
        pullRequest: ref.tag === undefined && ref.branch !== base,
        files: ZERO.test(ref.remoteSha) ? undefined : changedFiles(cwd, `${ref.remoteSha}..${ref.localSha}`),
        prFiles: changedFiles(cwd, `${remote}/${base}...${ref.localSha}`),
      },
      { repository: originSlug(cwd), publicRepo: config.publicRepo },
    );
    return { ...entry, usd: expectedCost(jobs, cost), jobs: jobs.length };
  });

  return ledger.locked(() => {
    // A push that starts no jobs costs nothing, and pushing the same commit again after a failed push is not a new one.
    const past = ledger.recent(now);
    const counted = planned.filter((p) => p.jobs > 0 && !past.some((e) => e.sha === p.sha && e.ref === p.ref));
    const spent = past.reduce((s, e) => s + e.usd, 0);
    let repoUsd = spent;
    for (const [i, p] of counted.entries()) {
      const branch = [...past, ...counted.slice(0, i)].filter((e) => e.branch === p.branch);
      repoUsd += p.usd;
      const reason = overLimit(
        {
          branchPushesLastHour: branch.filter((e) => withinHour(e, now)).length + 1,
          branchUsd: branch.reduce((s, e) => s + e.usd, 0) + p.usd,
          repoUsd,
        },
        config.limits,
      );
      if (reason) return { allowed: false, message: blownMessage(p, reason, agent) };
    }
    for (const p of counted) ledger.append(p);
    const jobs = planned.reduce((s, p) => s + p.jobs, 0);
    const price = planned.reduce((s, p) => s + p.usd, 0);
    const message =
      jobs === 0
        ? 'pushfuse: this push starts no CI jobs.'
        : `pushfuse: this push starts ${jobs} CI job${jobs === 1 ? '' : 's'}, about ${usd(price)}. ` +
          `Last 24 hours: ${usd(repoUsd)} of ${usd(config.limits.usdPerDay)}.`;
    return { allowed: true, message };
  });
}

/** Written to be read by a coding agent as much as by a person. */
function blownMessage(p: PushEntry, reason: string, agent: string | undefined): string {
  return [
    `pushfuse: push to "${p.ref.replace(/^refs\/(heads|tags)\//, '')}" stopped, because ${reason}.`,
    `This push would start ${p.jobs} CI job${p.jobs === 1 ? '' : 's'}, about ${usd(p.usd)}.`,
    '',
    'What to do instead:',
    '  1. Keep committing locally. Nothing is lost.',
    '  2. Run the tests on this machine, and push once when they pass.',
    agent
      ? '  3. If the push is needed now, stop and ask the person you work for. Only they should run "pushfuse reset".'
      : '  3. If the push is needed now, run "npx github:rajak73/pushfuse reset" and push again.',
  ].join('\n');
}
