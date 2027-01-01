/** Workflows that real projects use and that pushfuse once counted wrongly. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countJobs, scan } from '../src/scan.ts';
import { type ExpandOptions, type JobRun, type Repo, calledPath, jobsForPush, parseWorkflow } from '../src/workflow.ts';
import { cli, gitRepo, wf } from './helpers.ts';

const pr = { branch: 'feature/x', defaultBranch: 'main', pullRequest: true };
const run = (jobs: string, options: ExpandOptions = {}): JobRun[] =>
  jobsForPush({ workflows: [wf(`on: pull_request\njobs:\n${jobs}`)], errors: [] }, pr, { repository: 'me/app', ...options });
const ids = (jobs: JobRun[]): string[] => jobs.map((j) => j.jobId + (j.maybe ? '?' : '') + (j.open ? '+' : ''));
const job = (id: string, more = ''): string => `  ${id}:\n    runs-on: ubuntu-latest\n${more && `    ${more}\n`}`;

test('a matrix list can come from fromJSON', () => {
  const list = `strategy: { matrix: { v: "\${{ fromJSON('[1, 2, 3]') }}" } }`;
  assert.deepEqual(ids(run(job('a', list))), ['a', 'a', 'a']);
  const chosen = `strategy: { matrix: { os: "\${{ fromJSON(github.event_name == 'push' && '[\\"a\\"]' || '[\\"b\\", \\"c\\"]') }}" } }`;
  assert.deepEqual(ids(run(job('a', chosen))), ['a', 'a']);
  const whole = `strategy: { matrix: "\${{ fromJSON('{\\"v\\": [1, 2], \\"include\\": [{\\"v\\": 9}]}') }}" }`;
  assert.deepEqual(ids(run(job('a', whole))), ['a', 'a', 'a']);
});

test('a list that comes from an input of a called workflow is known', () => {
  const caller = wf(`on: pull_request\njobs:\n  call:\n    uses: ./.github/workflows/inner.yml\n    with: { versions: '["18", "20", "22"]' }\n`, 'caller.yml');
  const inner = wf(`on: { workflow_call: { inputs: { versions: { type: string } } } }\njobs:\n${job('test', 'strategy: { matrix: { v: "${{ fromJSON(inputs.versions) }}" } }')}`, 'inner.yml');
  assert.deepEqual(ids(jobsForPush({ workflows: [caller, inner], errors: [] }, pr)), ['test', 'test', 'test']);
});

test('a matrix that a script builds counts once, and says that there may be many more', () => {
  const built = 'strategy: { matrix: { v: "${{ fromJSON(needs.plan.outputs.list) }}" } }\n    needs: plan';
  const jobs = run(job('plan') + job('test', built));
  assert.deepEqual(ids(jobs), ['plan', 'test+']);
  assert.equal(countJobs(jobs).text, 'at least 2 jobs');
  // A default behind an unknown value is a guess too.
  assert.deepEqual(ids(run(job('a', `strategy: { matrix: { v: "\${{ fromJSON(vars.LIST || '[1, 2]') }}" } }`))), ['a+', 'a+']);
});

test('upper and lower case do not matter in the names of matrix values', () => {
  const matrix = `strategy: { matrix: { OS: [linux, mac], node: [20, 22], exclude: [{ os: mac, node: 20 }], include: [{ os: linux, extra: 1 }] } }`;
  assert.equal(run(job('a', matrix)).length, 3);
});

test('doubt about one job spreads to the jobs that need it', () => {
  const jobs = run(job('changes') + job('build', 'needs: changes\n    if: needs.changes.outputs.code') + job('test', 'needs: [build]') + job('done', 'needs: [test]\n    if: always()'));
  assert.deepEqual(ids(jobs), ['changes', 'build?', 'test?', 'done']);
  assert.equal(countJobs(jobs).text, 'up to 4 jobs');
  assert.match(countJobs(jobs).notes[0]!, /^2 of them may be skipped/);
});

test('a job can look at how the jobs before it ended', () => {
  const jobs = run(
    job('deploy', "if: github.event_name == 'push'") +
      job('after', "needs: deploy\n    if: always() && needs.deploy.result == 'success'") +
      job('report', "needs: deploy\n    if: always() && needs.deploy.result == 'skipped'"),
  );
  assert.deepEqual(ids(jobs), ['report']);
});

test('a job is skipped when any job above it was, not only the jobs it names', () => {
  // Checked on GitHub: deploy was skipped, notify ran, after was skipped and checked ran.
  const chain = (deploy: string) =>
    run(deploy + job('notify', 'needs: deploy\n    if: always()') + job('after', 'needs: notify') + job('checked', 'needs: notify\n    if: ${{ !cancelled() }}'));
  assert.deepEqual(ids(chain(job('deploy', "if: github.event_name == 'push'"))), ['notify', 'checked']);
  assert.deepEqual(ids(chain(job('changes') + job('deploy', 'needs: changes\n    if: needs.changes.outputs.code'))), [
    'changes',
    'deploy?',
    'notify',
    'after?',
    'checked',
  ]);
});

test('knows that a person pushes and not a bot, but not which person', () => {
  assert.deepEqual(ids(run(job('a', "if: github.actor == 'dependabot[bot]'") + job('b', "if: github.actor != 'dependabot[bot]'"))), ['b']);
  assert.deepEqual(ids(run(job('a', "if: contains(join(github.event.pull_request.labels.*.name, ','), 'full')") + job('b', 'if: "!github.event.pull_request.draft"'))), ['b']);
  assert.deepEqual(ids(run(job('a', "if: github.actor == 'octocat'") + job('b', "if: github.actor != 'octocat'") + job('c', 'if: github.actor == github.event.pull_request.user.login'))), ['a?', 'b?', 'c']);
  assert.deepEqual(ids(run(job('a', `if: contains(fromJSON('["octocat", "hubot"]'), github.actor)`) + job('b', `if: contains(fromJSON('["renovate[bot]", "hubot"]'), github.actor)`))), ['a?']);
});

test('a pull request from a fork can run other jobs', () => {
  const jobs = job('inside', 'if: github.event.pull_request.head.repo.full_name == github.repository') + job('outside', 'if: github.event.pull_request.head.repo.fork');
  assert.deepEqual(ids(run(jobs)), ['inside']);
  assert.deepEqual(ids(run(jobs, { fork: true })), ['outside']);
});

test('follows workflows of another repository when it has them', () => {
  assert.equal(calledPath('.github/workflows/ci.yml', './.github/workflows/a.yml'), '.github/workflows/a.yml');
  assert.equal(calledPath('org/shared/.github/workflows/ci.yml@v2', './.github/workflows/a.yml'), 'org/shared/.github/workflows/a.yml@v2');
  assert.equal(calledPath('.github/workflows/ci.yml', 'org/shared/.github/workflows/a.yml@v2'), 'org/shared/.github/workflows/a.yml@v2');

  const shared = (name: string, jobs: string) => parseWorkflow(`org/shared/.github/workflows/${name}@v2`, `on: workflow_call\njobs:\n${jobs}`);
  const repo: Repo = { workflows: [wf('on: pull_request\njobs:\n  call:\n    uses: org/shared/.github/workflows/ci.yml@v2\n')], errors: [] };
  assert.deepEqual(jobsForPush(repo, pr).map((j) => j.external), [true]);
  repo.called = [shared('ci.yml', `${job('a')}  more:\n    uses: ./.github/workflows/b.yml\n`), shared('b.yml', job('b'))];
  const jobs = jobsForPush(repo, pr);
  assert.deepEqual(jobs.map((j) => [j.fullName, j.startedBy, j.external]), [
    ['call / a', '.github/workflows/ci.yml', false],
    ['call / more / b', '.github/workflows/ci.yml', false],
  ]);
  // The missing time limit is real, but nobody can fix it in this repository.
  const { findings } = scan(repo, { scenario: pr, pushes: 1, gap: 5 });
  assert.deepEqual(findings.filter((f) => f.rule === 'no-timeout').map((f) => f.fixable), [false, false]);
});

test('only says that jobs run twice when they do', () => {
  const twice = (jobs: string) =>
    scan({ workflows: [wf(`on: [push, pull_request]\njobs:\n${jobs}`)], errors: [] }, { scenario: pr, pushes: 1, gap: 5 }).findings.filter((f) => f.rule === 'runs-twice');
  assert.match(twice(job('a') + job('b'))[0]!.problem, /every job runs twice/);
  assert.match(twice(job('a') + job('b', "if: github.event_name == 'push'"))[0]!.problem, /some jobs run twice/);
  assert.equal(twice(job('a', "if: github.event_name == 'push'") + job('b', "if: github.event_name == 'pull_request'")).length, 0);
});

test('people who started pushfuse with npx are told the npx command', async (t) => {
  const { work } = gitRepo(t, { '.github/workflows/ci.yml': `on: pull_request\njobs:\n${job('a')}` });
  const [npx, installed] = await Promise.all([cli(['scan'], work, { npm_command: 'exec' }), cli(['scan'], work)]);
  assert.match(npx.out, /Next: npx github:rajak73\/pushfuse fix shows/);
  assert.match(installed.out, /Next: pushfuse fix shows/);
});
