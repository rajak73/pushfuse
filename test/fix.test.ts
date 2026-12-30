import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fixWorkflow } from '../src/fix.ts';
import { cancelsOldRuns } from '../src/workflow.ts';
import { cli, gitRepo, wf } from './helpers.ts';

const CI = `name: CI
on: [push, pull_request]

# All the jobs
jobs:
  test: # the tests
    name: "Test"
    runs-on: ubuntu-latest # cheap
    # keep this comment
    steps:
      - run: npm test
  big:
    runs-on:
      - ubuntu-latest
      - x64
    steps: []
  limited:
    timeout-minutes: 5
    runs-on: ubuntu-latest
    steps: []
  shared:
    uses: ./.github/workflows/x.yml
`;

test('only inserts lines, in the right places', () => {
  const { text } = fixWorkflow(wf(CI));
  assert.equal(
    text,
    CI.replace(
      '# All the jobs\n',
      `concurrency:
  group: \${{ github.workflow }}-\${{ github.ref == format('refs/heads/{0}', github.event.repository.default_branch) && github.run_id || github.ref }}
  cancel-in-progress: true

# All the jobs
`,
    )
      .replace('# cheap\n', '# cheap\n    timeout-minutes: 30\n')
      .replace('      - x64\n', '      - x64\n    timeout-minutes: 30\n'),
  );
});

test('the concurrency it adds cancels on branches and leaves the default branch alone', () => {
  const { concurrency } = wf(fixWorkflow(wf(CI)).text);
  const ctx = (ref: string) => ({ 'github.workflow': 'CI', 'github.ref': ref, 'github.event.repository.default_branch': 'main' });
  assert.equal(cancelsOldRuns(concurrency, ctx('refs/pull/1/merge')), true);
  assert.equal(cancelsOldRuns(concurrency, ctx('refs/heads/feature/x')), true);
  assert.equal(cancelsOldRuns(concurrency, ctx('refs/heads/main')), false);
});

test('running it twice changes nothing more', () => {
  const once = fixWorkflow(wf(CI)).text;
  const twice = fixWorkflow(wf(once));
  assert.equal(twice.edits.length, 0);
  assert.equal(twice.text, once);
});

test('keeps Windows line endings, and copes with a missing last newline', () => {
  const crlf = fixWorkflow(wf(CI.replaceAll('\n', '\r\n'))).text;
  assert.equal(crlf.replaceAll('\r\n', ''), crlf.replace(/\r?\n/g, ''));
  assert.match(crlf, /timeout-minutes: 30\r\n/);
  const last = 'on: workflow_dispatch\njobs:\n  a:\n    steps: []\n    runs-on: ubuntu-latest';
  assert.equal(fixWorkflow(wf(last)).text, `${last}\n    timeout-minutes: 30`);
});

test('uses twice the longest run when there is history', () => {
  const seen = { '.github/workflows/ci.yml::Test': { average: 9, longest: 21, runs: 4 } };
  assert.match(fixWorkflow(wf(CI), seen).text, /# cheap\n    timeout-minutes: 45\n/);
});

test('does not cut off a long job whose name holds a matrix value', () => {
  const text = 'on: push\njobs:\n  a:\n    name: Build ${{ matrix.os }}\n    runs-on: ubuntu-latest\n    steps: []\n';
  const seen = { '.github/workflows/ci.yml::Build linux': { average: 40, longest: 55, runs: 3 } };
  assert.match(fixWorkflow(wf(text), seen).text, /timeout-minutes: 110\n/);
});

test('leaves the risky cases to a person', () => {
  const job = 'runs-on: ubuntu-latest\n    timeout-minutes: 5\n    steps: []';
  const notes = (text: string) => {
    const f = fixWorkflow(wf(text));
    assert.equal(f.edits.length, 0);
    return f.notes.join();
  };
  assert.match(notes(`on: { push: {}, workflow_call: {} }\njobs:\n  a:\n    ${job}\n`), /callers/);
  assert.match(notes(`on: push\njobs:\n  a:\n    environment: prod\n    ${job}\n`), /deploys/);
  assert.match(notes(`on: { pull_request: { types: [labeled, synchronize] } }\njobs:\n  a:\n    ${job}\n`), /label/);
  assert.match(notes('on: workflow_dispatch\njobs:\n  a: { runs-on: ubuntu-latest, steps: [] }\n'), /by hand/);
  assert.equal(notes(`on: { push: { branches: [main] } }\njobs:\n  a:\n    ${job}\n`), '');
  assert.equal(notes(`on: { push: { tags: ['v*'] } }\njobs:\n  a:\n    ${job}\n`), '');
});

test('fix leaves an unsafe workflow alone and changes the other files', async (t) => {
  const unsafe = `on: pull_request
jobs:
  a:
    ? runs-on
    : ubuntu-latest
    steps: []
`;
  const { work } = gitRepo(t, {
    '.github/workflows/a.yml': unsafe,
    '.github/workflows/b.yml': CI,
  });
  const r = await cli(['fix', '--write'], work);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /a\.yml[\s\S]*not changed: .*safely/);
  assert.match(r.out, /Changed 1 file\./);
  assert.equal(readFileSync(join(work, '.github/workflows/a.yml'), 'utf8'), unsafe);
  assert.match(readFileSync(join(work, '.github/workflows/b.yml'), 'utf8'), /timeout-minutes: 30/);
});

test('fix without --write exits with 1 while it has changes to make, and 0 once they are made', async (t) => {
  const { work } = gitRepo(t, { '.github/workflows/ci.yml': CI });
  const pending = await cli(['fix'], work);
  assert.equal(pending.code, 1, pending.err);
  assert.match(pending.out, /Run pushfuse fix --write to change 1 file\./);
  assert.equal((await cli(['fix', '--write'], work)).code, 0);
  const done = await cli(['fix'], work);
  assert.equal(done.code, 0, done.err);
  assert.match(done.out, /Nothing to fix\./);
});
