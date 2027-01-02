import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { type Attribution, UNKNOWN, attributeFacts } from '@pushfuse/core/attribution';
import { usd } from '@pushfuse/core/money';
import { PRICE_LIST } from '@pushfuse/core/pricing';
import { sourceNote } from '@pushfuse/core/sources';
import { type Config, loadConfig } from './config.ts';
import { expectedCost } from './estimate.ts';
import { defaultBranch, git, originSlug, pushScenario, pushedCommits, repoRoot, stateDir, tryGit } from './git.ts';
import { Ledger, type PushEntry, TAGS, withinHour } from './ledger.ts';
import { overLimit } from './limits.ts';
import { loadRepo } from './repo.ts';
import { jobsForPush } from './workflow.ts';

const MARK = '# installed by pushfuse';
const ZERO = /^0+$/;
const SKIP_CI = /\[(skip ci|ci skip|no ci|skip actions|actions skip)\]|^skip-checks:\s*true$/im;

/**
 * What the shell's environment says about the agent it belongs to, or undefined when it shows none. Only the shell
 * tells who will read what pushfuse prints, so it alone decides what a push from an agent is stopped with, whether
 * only-agents checks it, and whether reset may run. The evidence pushfuse records for a push goes further.
 */
export function shellAgent(env: NodeJS.ProcessEnv): Attribution | undefined {
  const shell = attributeFacts({ env });
  return shell.evidence.length > 0 ? shell : undefined;
}

export function hookPath(cwd: string): string {
  return resolve(cwd, git(cwd, 'rev-parse', '--git-path', 'hooks'), 'pre-push');
}

const BUNDLE = '"$(git rev-parse --git-common-dir)/pushfuse/pushfuse.mjs"';
/** The hook lets the push through when pushfuse or Node is missing, as in a desktop Git app with a short PATH. */
const HOOK = `#!/bin/sh
${MARK}
fuse=${BUNDLE}
[ -f "$fuse" ] || exit 0
if ! command -v node >/dev/null 2>&1; then
  echo "pushfuse: could not find node, so this push was not checked" >&2
  exit 0
fi
exec node "$fuse" pre-push "$@"
`;
/** The same for people who add it to a hook of their own. */
const LINE = `fuse=${BUNDLE}; [ ! -f "$fuse" ] || node "$fuse" pre-push "$@" || exit 1`;

/** The real path of a file that may not exist yet. */
function realish(path: string): string {
  let dir = dirname(path);
  while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir);
  return join(realpathSync(dir), relative(dir, path));
}

export type ArmResult = { ok: true; path: string } | { ok: false; path: string; line: string; shared: boolean };

const inside = (dir: string, path: string): boolean => !relative(dir, path).startsWith('..') && !isAbsolute(relative(dir, path));

/** Install the push hook. Another tool's hook is never overwritten, and a hooks folder shared by many repositories is left alone. */
export function arm(cwd: string, bundle: string): ArmResult {
  const dir = stateDir(cwd);
  mkdirSync(dir, { recursive: true });
  const copy = join(dir, 'pushfuse.mjs');
  if (resolve(bundle) !== copy) copyFileSync(bundle, copy);

  const path = hookPath(cwd);
  const shared = !inside(realpathSync(dirname(dir)), realish(path)) && !inside(realpathSync(repoRoot(cwd)), realish(path));
  if (shared || (existsSync(path) && !readFileSync(path, 'utf8').includes(MARK))) {
    // Husky writes its own files in .husky/_ and reads yours from .husky.
    return { ok: false, path: path.replace(/([\\/]\.husky)[\\/]_(?=[\\/])/, '$1'), line: LINE, shared };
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

export interface Verdict {
  allowed: boolean;
  message: string;
}

/** A push as it will be counted, with the agent it is for still to be read. */
type Planned = Omit<PushEntry, 'agent' | 'by'> & { agent: () => Attribution };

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
  const shell = shellAgent(env);
  const refs = parseRefs(stdin);
  if (refs.length === 0 || (config.onlyAgents && !shell)) return { allowed: true, message: '' };

  const repo = loadRepo(root);
  const base = defaultBranch(cwd, remote);
  const ledger = new Ledger(stateDir(cwd));
  const durations = ledger.durations();
  const cost = { publicRepo: config.publicRepo, assumeMinutes: config.assumeMinutes, durations };

  const planned: Planned[] = refs.map((ref) => {
    const from = ZERO.test(ref.remoteSha) ? undefined : ref.remoteSha;
    const entry = { type: 'push' as const, at: now, branch: ref.branch ?? TAGS, ref: ref.ref, sha: ref.localSha, prices: PRICE_LIST.version };
    // The commits are read only for a push that is counted, as reading them takes time.
    const agent = (): Attribution => attributeFacts({ env, branch: ref.branch, commits: pushedCommits(cwd, ref.localSha, from) });
    if (SKIP_CI.test(tryGit(cwd, 'log', '-1', '--format=%B', ref.localSha) ?? '')) return { ...entry, usd: 0, jobs: 0, agent };
    const scenario = pushScenario(cwd, remote, base, { branch: ref.branch, tag: ref.tag, from, to: ref.localSha });
    const jobs = jobsForPush(repo, scenario, { repository: originSlug(cwd), publicRepo: config.publicRepo });
    return { ...entry, usd: expectedCost(jobs, cost), jobs: jobs.length, agent };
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
      if (reason) return { allowed: false, message: blownMessage(p, reason, shell !== undefined) };
    }
    for (const { agent, ...p } of counted) {
      const a = agent();
      ledger.append({ ...p, agent: a, by: a.agent ?? UNKNOWN });
    }
    const jobs = planned.reduce((s, p) => s + p.jobs, 0);
    const price = planned.reduce((s, p) => s + p.usd, 0);
    const message =
      jobs === 0
        ? 'pushfuse: this push starts no CI jobs.'
        : `pushfuse: this push starts ${jobs} CI job${jobs === 1 ? '' : 's'}, about ${usd(price)}. ` +
          `Last 24 hours: ${usd(repoUsd)} of ${usd(config.limits.usdPerDay)}, estimated.`;
    return { allowed: true, message };
  });
}

/** Written to be read by a coding agent as much as by a person. */
function blownMessage(p: Pick<PushEntry, 'ref' | 'jobs' | 'usd'>, reason: string, toAgent: boolean): string {
  return [
    `pushfuse: push to "${p.ref.replace(/^refs\/(heads|tags)\//, '')}" stopped, because ${reason}.`,
    `This push would start ${p.jobs} CI job${p.jobs === 1 ? '' : 's'}, about ${usd(p.usd)}.`,
    sourceNote('estimated'),
    '',
    'What to do instead:',
    '  1. Keep committing locally. Nothing is lost.',
    '  2. Run the tests on this machine, and push once when they pass.',
    toAgent
      ? '  3. If the push is needed now, stop and ask the person you work for. Only they should run "pushfuse reset".'
      : '  3. If the push is needed now, run "npx github:rajak73/pushfuse reset" and push again.',
  ].join('\n');
}
