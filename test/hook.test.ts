import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { UNKNOWN } from '@pushfuse/core/attribution';
import { PRICE_LIST } from '@pushfuse/core/pricing';
import { parseConfig } from '../src/config.ts';
import { parseRefs } from '../src/hook.ts';
import { cleanEnv, cli, gitRepo, run } from './helpers.ts';

const WORKFLOW = `on: { push: { paths-ignore: ['docs/**'] } }
jobs: { t: { runs-on: ubuntu-latest, steps: [] } }
`;
const CLAUDE_TRAILER = 'Co-Authored-By: Claude <noreply@anthropic.com>';

interface Counted {
  branch: string;
  by: string;
  agent: { evidence: { value: string }[] };
}
const ledgerOf = (work: string): Counted[] =>
  readFileSync(join(work, '.git', 'pushfuse', 'ledger.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
/** Each counted push as its branch, its agent and the values of its evidence. */
const agents = (work: string): [string, string, string[]][] => ledgerOf(work).map((e) => [e.branch, e.by, e.agent.evidence.map((x) => x.value)]);

async function armed(t: TestContext, limits: string) {
  const repo = gitRepo(t, { '.github/workflows/ci.yml': WORKFLOW, '.pushfuse.yml': limits });
  const arm = await cli(['arm'], repo.work);
  assert.equal(arm.code, 0, arm.err);
  repo.git('switch', '-q', '-c', 'feature/x');
  let n = 0;
  const commitAndPush = (env: NodeJS.ProcessEnv = {}, file = 'a.txt', cwd = repo.work, message?: string) => {
    writeFileSync(join(cwd, file.replace('docs/', '')), String(++n));
    if (file.startsWith('docs/')) {
      execFileSync('sh', ['-c', `mkdir -p docs && mv ${file.replace('docs/', '')} ${file}`], { cwd });
    }
    execFileSync('git', ['add', '-A'], { cwd, env: cleanEnv() });
    execFileSync('git', ['commit', '-q', '-m', message ?? `change ${n}`], { cwd, env: cleanEnv() });
    return run('git', ['push', 'origin', 'HEAD'], cwd, env);
  };
  return { ...repo, commitAndPush };
}

test('lets pushes through until the limit, then stops them before they reach the remote', async (t) => {
  const { work, git, commitAndPush } = await armed(t, 'limits: { pushes-per-hour: 2 }');
  const first = await commitAndPush();
  assert.equal(first.code, 0, first.err);
  assert.match(first.err, /starts 1 CI job, about \$0\.03/);
  assert.equal((await commitAndPush()).code, 0);
  const pushed = git('rev-parse', 'HEAD');

  const third = await commitAndPush({ CLAUDECODE: '1' });
  assert.notEqual(third.code, 0);
  assert.match(third.err, /push 3 to the branch in an hour, and the limit is 2/);
  assert.match(third.err, /ask the person you work for/);
  assert.equal(git('ls-remote', 'origin', 'refs/heads/feature/x').split('\t')[0], pushed.trim());

  const refused = await cli(['reset'], work, { CLAUDECODE: '1' });
  assert.equal(refused.code, 2);
  assert.match(refused.err, /belongs to an agent \(claude, likely: the shell has CLAUDECODE set\)\. Ask them to run it\./);
  assert.equal((await cli(['reset'], work)).code, 0);
  assert.equal((await run('git', ['push', 'origin', 'HEAD'], work)).code, 0);
  assert.match((await cli(['status'], work)).out, /feature\/x +1 in the last hour/);
});

test('stops on dollars, for the branch and for the repository', async (t) => {
  const branch = await armed(t, 'limits: { usd-per-branch-per-day: 0.05 }');
  assert.equal((await branch.commitAndPush()).code, 0);
  assert.match((await branch.commitAndPush()).err, /this branch would reach \$0\.06/);

  const repo = await armed(t, 'limits: { usd-per-day: 0.05 }');
  assert.equal((await repo.commitAndPush()).code, 0);
  repo.git('switch', '-q', '-c', 'feature/y');
  assert.match((await repo.commitAndPush()).err, /this repository would reach \$0\.06/);
});

test('says its dollars are estimated, and stores the price list it used', async (t) => {
  const { work, commitAndPush } = await armed(t, 'limits: { pushes-per-hour: 1 }');
  assert.match((await commitAndPush()).err, /about \$0\.03\. Last 24 hours: \$0\.03 of \$[\d.,]+, estimated\./);
  const ledger = join(work, '.git', 'pushfuse', 'ledger.jsonl');
  const [entry] = readFileSync(ledger, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(entry.prices, PRICE_LIST.version);
  assert.doesNotMatch((await cli(['status'], work)).out, /earlier price list/);

  const blown = await commitAndPush();
  assert.notEqual(blown.code, 0);
  assert.match(blown.err, /about \$0\.03\.\nDollars are estimated: the jobs the workflow files start, at GitHub's list prices of /);

  // A push checked before price lists had versions.
  appendFileSync(ledger, `${JSON.stringify({ ...entry, sha: 'old', prices: undefined })}\n`);
  const status = await cli(['status'], work);
  assert.match(status.out, /estimated\.\n1 of these pushes was estimated with an earlier price list\.\n$/);
});

test('records which agent each push is for and what shows it, from the commits it adds, and never a person', async (t) => {
  const { work, git, commitAndPush } = await armed(t, '');
  git('switch', '-q', '-c', 'claude/x');
  assert.equal((await commitAndPush({ CLAUDECODE: '1' }, 'a.txt', work, `Fix it\n\n${CLAUDE_TRAILER}`)).code, 0);
  // The next push to the branch, and a branch started from it, add one commit each: the one the remote has is not read again.
  assert.equal((await commitAndPush()).code, 0);
  git('switch', '-q', '-c', 'feature/y');
  assert.equal((await commitAndPush()).code, 0);

  const path = join(work, '.git', 'pushfuse', 'ledger.jsonl');
  const text = readFileSync(path, 'utf8');
  // The commits' author is a person, whose name and address are never kept.
  assert.doesNotMatch(text, /test@example\.com|"Test/);
  const entries = text.trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(entries.map((e) => e.by), ['claude', 'claude', UNKNOWN]);
  assert.deepEqual(entries.map((e) => e.agent.evidence.map((x: { value: string }) => x.value)), [['claude/x', 'CLAUDECODE', 'noreply@anthropic.com'], ['claude/x'], []]);
  const person = entries[2];

  // A push counted by pushfuse 1.3, which kept no evidence, and a line edited to claim an account, which a push cannot show.
  appendFileSync(path, `${JSON.stringify({ ...person, sha: 'old', agent: undefined, by: 'claude-code' })}\n`);
  const forged = { agent: 'copilot', confidence: 'confirmed', evidence: [{ kind: 'actor', value: 'Copilot', agent: 'copilot', strength: 'confirmed' }] };
  appendFileSync(path, `${JSON.stringify({ ...person, sha: 'forged', agent: forged, by: 'copilot' })}\n`);
  const status = (await cli(['status'], work)).out;
  assert.match(status, /claude\/x +2 in the last hour .* claude, likely\n/);
  assert.match(status, /feature\/y +3 in the last hour .* unknown; claude, no evidence\n/);
  assert.match(status, /\n {2}1 push {4}claude, likely: the branch is claude\/x, the shell has CLAUDECODE set, and a commit is co-authored by noreply@anthropic\.com\.\n/);
  assert.match(status, /\n {2}1 push {4}claude, likely: the branch is claude\/x\.\n/);
  assert.match(status, /\n {2}2 pushes {2}unknown: nothing points to an agent\.\n/);
  assert.match(status, /\n {2}1 push {4}claude, no evidence: counted by pushfuse 1\.3 or earlier, which found it in the shell's variables and kept no evidence\.\n/);
});

test('reads only the commits a push brings in, and none that a branch of any remote has, as after a merge, a rebase or a fork', async (t) => {
  const { work, git, commitAndPush } = await armed(t, '');
  assert.equal((await commitAndPush({}, 'x.txt')).code, 0);
  // Someone's push to main brings in a commit of Claude's.
  git('switch', '-q', 'main');
  assert.equal((await commitAndPush({}, 'a.txt', work, `Fix it\n\n${CLAUDE_TRAILER}`)).code, 0);
  // A person merges main into their branch, and another rebases theirs onto it.
  git('switch', '-q', 'feature/x');
  git('merge', '-q', '--no-edit', 'main');
  assert.equal((await run('git', ['push', 'origin', 'HEAD'], work)).code, 0);
  git('switch', '-q', '-c', 'feature/r', 'main~1');
  assert.equal((await commitAndPush({}, 'r.txt')).code, 0);
  git('rebase', '-q', 'main');
  assert.equal((await run('git', ['push', '-f', 'origin', 'HEAD'], work)).code, 0);
  // A fork's branch, started from the main of the repository it was made from, which has a commit of Cursor's.
  const upstream = join(work, '..', 'upstream.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', upstream], { env: cleanEnv() });
  git('remote', 'add', 'upstream', upstream);
  git('switch', '-q', '-c', 'up', 'main');
  writeFileSync(join(work, 'u.txt'), 'u');
  git('add', '-A');
  git('commit', '-q', '-m', 'Up\n\nCo-authored-by: Cursor <cursoragent@cursor.com>');
  git('-c', 'core.hooksPath=/dev/null', 'push', '-q', 'upstream', 'HEAD:refs/heads/main');
  git('fetch', '-q', 'upstream');
  assert.equal((await commitAndPush({}, 'f.txt')).code, 0);
  assert.deepEqual(agents(work), [
    ['feature/x', UNKNOWN, []],
    ['main', 'claude', ['noreply@anthropic.com']],
    ['feature/x', UNKNOWN, []],
    ['feature/r', UNKNOWN, []],
    ['feature/r', UNKNOWN, []],
    ['up', UNKNOWN, []],
  ]);
});

test('a push to a URL reads the commits on no branch of a remote, and none when this clone knows no remote branch at all', async (t) => {
  const { work, git, commitAndPush } = await armed(t, '');
  assert.equal((await commitAndPush({}, 'a.txt', work, `Fix it\n\n${CLAUDE_TRAILER}`)).code, 0);
  writeFileSync(join(work, 'b.txt'), 'b');
  git('add', '-A');
  git('commit', '-q', '-m', 'More\n\nCo-authored-by: Cursor <cursoragent@cursor.com>');
  const url = join(work, '..', 'remote.git');
  assert.equal((await run('git', ['push', url, 'HEAD:refs/heads/z'], work)).code, 0);
  // With nothing to compare with, nothing tells which commits are new.
  for (const ref of git('for-each-ref', '--format=%(refname)', 'refs/remotes/').split('\n').filter(Boolean)) git('update-ref', '-d', ref);
  assert.equal((await run('git', ['push', url, 'HEAD:refs/heads/w'], work)).code, 0);
  assert.deepEqual(agents(work), [
    ['feature/x', 'claude', ['noreply@anthropic.com']],
    ['z', 'cursor', ['cursoragent@cursor.com']],
    ['w', UNKNOWN, []],
  ]);
});

test('a signed commit is read the same when git is set to show signatures', async (t) => {
  if (spawnSync('ssh-keygen', ['-?']).error) return t.skip('needs ssh-keygen');
  const { work, git } = await armed(t, '');
  const key = join(work, '..', 'key');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', '', '-f', key]);
  writeFileSync(join(work, '..', 'allowed'), `test@example.com ${readFileSync(`${key}.pub`, 'utf8')}`);
  git('config', 'gpg.format', 'ssh');
  git('config', 'user.signingkey', key);
  git('config', 'gpg.ssh.allowedSignersFile', join(work, '..', 'allowed'));
  git('config', 'log.showSignature', 'true');
  writeFileSync(join(work, 'a.txt'), 'a');
  git('add', '-A');
  execFileSync('git', ['commit', '-q', '-S', '-m', 'Fix'], { cwd: work, env: cleanEnv({ GIT_AUTHOR_EMAIL: 'cursoragent@cursor.com' }) });
  assert.match(git('log', '-1', '--format=%ae'), /Good "git" signature/);
  assert.equal((await run('git', ['push', 'origin', 'HEAD'], work)).code, 0);
  assert.deepEqual(agents(work), [['feature/x', 'cursor', ['cursoragent@cursor.com']]]);
});

test('agents in separate worktrees share one budget', async (t) => {
  const { work, git, commitAndPush } = await armed(t, 'limits: { usd-per-day: 0.05 }');
  const other = join(work, '..', 'other');
  git('worktree', 'add', '-q', '-b', 'feature/z', other);
  assert.equal((await commitAndPush()).code, 0);
  assert.match((await commitAndPush({}, 'b.txt', other)).err, /this repository would reach/);
});

test('does not count pushes that start nothing, or the same commit twice', async (t) => {
  const { work, git, commitAndPush } = await armed(t, 'limits: { pushes-per-hour: 1 }');
  assert.equal((await commitAndPush()).code, 0);
  assert.match((await commitAndPush({}, 'docs/a.md')).err, /starts no CI jobs/);
  git('commit', '-q', '--allow-empty', '-m', 'notes [skip ci]');
  assert.match((await run('git', ['push', 'origin', 'HEAD'], work)).err, /starts no CI jobs/);
  assert.equal((await run('git', ['push', 'origin', '--delete', 'feature/x'], work)).code, 0);
});

test('counts tags, which share one limit', async (t) => {
  const { work, git } = gitRepo(t, {
    '.github/workflows/release.yml': "on: { push: { tags: ['v*'] } }\njobs: { r: { runs-on: macos-latest, if: \"startsWith(github.ref, 'refs/tags/')\", steps: [] } }\n",
    '.pushfuse.yml': 'limits: { pushes-per-hour: 2 }',
  });
  await cli(['arm'], work);
  const push = (tag: string) => {
    git('tag', tag);
    return run('git', ['push', 'origin', tag], work);
  };
  assert.match((await push('v1')).err, /starts 1 CI job, about \$0\.31/);
  assert.match((await push('notes')).err, /starts no CI jobs/);
  assert.equal((await push('v2')).code, 0);
  assert.match((await push('v3')).err, /push to "v3" stopped, because this would be push 3/);
});

test('only-agents leaves people alone', async (t) => {
  const { commitAndPush } = await armed(t, 'only-agents: true\nlimits: { pushes-per-hour: 0 }');
  assert.equal((await commitAndPush()).code, 0);
  assert.notEqual((await commitAndPush({ CURSOR_AGENT: '1' })).code, 0);
  assert.notEqual((await commitAndPush({ PUSHFUSE_AGENT: 'nightly' })).code, 0);
  // A shell can say it is not an agent's.
  assert.equal((await commitAndPush({ PUSHFUSE_AGENT: '0', CLAUDECODE: 'false' })).code, 0);
});

test('a broken config never blocks a push, and says so', async (t) => {
  const { work, commitAndPush } = await armed(t, 'limits: { pushes-per-hour: 1 }');
  writeFileSync(join(work, '.pushfuse.yml'), 'limits: { pushes-per-hours: 1 }');
  const push = await commitAndPush();
  assert.equal(push.code, 0);
  assert.match(push.err, /let through .*unknown settings: limits\.pushes-per-hours/);
});

test('never overwrites or removes a hook it did not write', async (t) => {
  const { work } = gitRepo(t, { '.github/workflows/ci.yml': WORKFLOW });
  const hook = join(work, '.git/hooks/pre-push');
  writeFileSync(hook, '#!/bin/sh\nexit 0\n');
  chmodSync(hook, 0o755);
  const arm = await cli(['arm'], work);
  assert.equal(arm.code, 1);
  assert.match(arm.out, /node "\$fuse" pre-push "\$@" \|\| exit 1/);
  await cli(['disarm'], work);
  assert.equal(readFileSync(hook, 'utf8'), '#!/bin/sh\nexit 0\n');
});

test('leaves a hooks folder alone that other repositories share', async (t) => {
  const { work, git } = gitRepo(t, { '.github/workflows/ci.yml': WORKFLOW });
  const shared = join(work, '..', 'hooks');
  git('config', 'core.hooksPath', shared);
  const arm = await cli(['arm'], work);
  assert.equal(arm.code, 1);
  assert.match(arm.out, /other repositories may share/);
  assert.equal(existsSync(join(shared, 'pre-push')), false);
});

test('points husky users at their own file', async (t) => {
  const { work, git } = gitRepo(t, { '.github/workflows/ci.yml': WORKFLOW, '.husky/_/pre-push': '#!/bin/sh\n' });
  git('config', 'core.hooksPath', '.husky/_');
  assert.match((await cli(['arm'], work)).out, /Add this line to \S+[\\/]\.husky[\\/]pre-push,/);
});

test('the line for other hooks works, and is harmless without pushfuse', async (t) => {
  const { work, git } = gitRepo(t, { '.github/workflows/ci.yml': WORKFLOW, '.pushfuse.yml': 'limits: { pushes-per-hour: 0 }' });
  const hook = join(work, '.git/hooks/pre-push');
  writeFileSync(hook, '#!/bin/sh\n');
  chmodSync(hook, 0o755);
  const line = /^ {2}(fuse=.*)$/m.exec((await cli(['arm'], work)).out)![1]!;
  writeFileSync(hook, `#!/bin/sh\n${line}\n`);
  git('commit', '-q', '--allow-empty', '-m', 'x');
  assert.match((await run('git', ['push', 'origin', 'main'], work)).err, /stopped/);
  renameSync(join(work, '.git/pushfuse'), join(work, '.git/gone'));
  assert.equal((await run('git', ['push', 'origin', 'main'], work)).code, 0);
});

test('lets the push through when node or pushfuse is missing', async (t) => {
  const { work, git, commitAndPush } = await armed(t, 'limits: { pushes-per-hour: 0 }');
  const bin = join(work, '..', 'bin');
  mkdirSync(bin);
  for (const tool of ['git', 'sh']) symlinkSync(execFileSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).trim(), join(bin, tool));
  const noNode = await commitAndPush({ PATH: bin });
  assert.equal(noNode.code, 0, noNode.err);
  assert.match(noNode.err, /could not find node/);
  renameSync(join(work, '.git/pushfuse'), join(work, '.git/gone'));
  git('commit', '-q', '--allow-empty', '-m', 'x');
  assert.equal((await run('git', ['push', 'origin', 'HEAD'], work)).code, 0);
});

test('disarm removes its own hook', async (t) => {
  const { work } = await armed(t, '');
  assert.match((await cli(['disarm'], work)).out, /Disarmed/);
  assert.equal(existsSync(join(work, '.git/hooks/pre-push')), false);
});

test('reads what git sends to the hook', () => {
  const z = '0'.repeat(40);
  const refs = parseRefs(`refs/heads/a 1111 refs/heads/b ${z}\nrefs/tags/v1 2222 refs/tags/v1 ${z}\n(delete) ${z} refs/heads/c 3333\n`);
  assert.deepEqual(refs, [
    { localSha: '1111', ref: 'refs/heads/b', branch: 'b', remoteSha: z },
    { localSha: '2222', ref: 'refs/tags/v1', tag: 'v1', remoteSha: z },
  ]);
  const four = [1, 2, 3, 4].map((n) => `refs/tags/v${n} 2222 refs/tags/v${n} ${z}\n`).join('');
  assert.deepEqual(parseRefs(four), []);
  assert.deepEqual(parseRefs(''), []);
});

test('checks the config', () => {
  assert.equal(parseConfig('').limits.pushesPerHour, 10);
  assert.throws(() => parseConfig('limits: { usd-per-day: lots }'), /should be a number/);
  assert.throws(() => parseConfig('only-agents: maybe'), /true or false/);
  assert.throws(() => parseConfig('- a'), /list of settings/);
});
