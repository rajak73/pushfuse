import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { cli, gitRepo, write } from './helpers.ts';

const workflows = {
  '.github/workflows/docs.yml': `on: { push: { paths: ['docs/**'] } }
jobs:
  docs:
    runs-on: ubuntu-latest
    strategy: { matrix: { version: [1, 2] } }
    steps: []`,
  '.github/workflows/review.yml': `on: { pull_request: { paths: ['docs/**'] } }
jobs: { review: { runs-on: ubuntu-latest, steps: [] } }`,
  '.github/workflows/source.yml': `on: { push: { paths: ['src/**'] } }
jobs: { source: { runs-on: ubuntu-latest, steps: [] } }`,
};

test('scan --here separates this push from the whole PR and counts excluded workflows once', async (t) => {
  const { work, git } = gitRepo(t, workflows);
  git('switch', '-c', 'feature/x');
  write(work, { 'docs/first.md': 'already pushed' });
  git('add', '.');
  git('commit', '-m', 'docs');
  git('update-ref', 'refs/remotes/origin/feature/x', 'HEAD');
  write(work, { 'src/café file.ts': 'new' });
  git('add', '.');
  git('commit', '-m', 'source');
  write(work, { 'docs/draft.md': 'not committed' });

  const here = await cli(['scan', '--here'], work);
  assert.equal(here.code, 0, here.err);
  assert.match(here.out, /feature\/x.*starts 2 jobs\./);
  assert.match(here.out, /Path filters leave out 1 workflow for this push\./);

  const json = await cli(['scan', '--here', '--json'], work);
  assert.equal(json.code, 0, json.err);
  const result = JSON.parse(json.out);
  assert.deepEqual(result.scenario.files, ['src/café file.ts']);
  assert.deepEqual(result.scenario.prFiles, ['docs/first.md', 'src/café file.ts']);
  assert.equal(result.excludedWorkflows, 1);
  assert.deepEqual(result.jobs.map((job: { jobId: string }) => job.jobId).sort(), ['review', 'source']);
  assert.equal(existsSync(join(work, '.git/pushfuse')), false);

  const plain = JSON.parse((await cli(['scan', '--json'], work)).out);
  assert.equal(plain.jobs.length, 4);
  assert.equal('scenario' in plain, false);
});

test('scan --here keeps an unknown push conservative but still filters the PR on a new branch', async (t) => {
  const { work, git } = gitRepo(t, workflows);
  git('switch', '-c', 'new');
  write(work, { 'src/main.ts': 'new' });
  git('add', '.');
  git('commit', '-m', 'source');
  const json = await cli(['scan', '--here', '--json'], work);
  assert.equal(json.code, 0, json.err);
  const result = JSON.parse(json.out);
  assert.equal(result.scenario.files, null);
  assert.deepEqual(result.scenario.prFiles, ['src/main.ts']);
  assert.equal(result.excludedWorkflows, 1);
  assert.equal(result.jobs.length, 3);
  assert.ok(result.jobs.every((job: { event: string }) => job.event === 'push'));
});

test('scan --here on the default branch can filter out every job before applying --max-usd', async (t) => {
  const { work, git } = gitRepo(t, workflows);
  write(work, { 'README.md': 'only the readme' });
  git('add', '.');
  git('commit', '-m', 'readme');
  const json = await cli(['scan', '--here', '--json', '--max-usd', '0'], work);
  assert.equal(json.code, 0, json.err);
  const result = JSON.parse(json.out);
  assert.equal(result.scenario.branch, 'main');
  assert.deepEqual(result.scenario.files, ['README.md']);
  assert.equal(result.scenario.pullRequest, false);
  assert.equal(result.scenario.prFiles, null);
  assert.equal(result.excludedWorkflows, 2);
  assert.deepEqual(result.jobs, []);
});

test('scan --here needs an attached local branch and never accepts a remote target', async (t) => {
  const { work, git } = gitRepo(t, workflows);
  for (const args of [['--branch', 'another'], ['owner/repo']]) {
    const result = await cli(['scan', '--here', ...args], work, { GITHUB_API_URL: 'http://127.0.0.1:1' });
    assert.equal(result.code, 2);
    assert.match(result.err, /--here/);
  }
  git('switch', '--detach');
  const result = await cli(['scan', '--here'], work);
  assert.equal(result.code, 2);
  assert.match(result.err, /detached HEAD/);
});
