import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { guardWorkflow } from '../src/guard.ts';
import { cli, gitRepo, wf } from './helpers.ts';

const CI = `name: CI
on: [push, pull_request]
jobs: # all of them
    # the tests
    test:
        name: Test
        runs-on: ubuntu-latest
        steps: []
    build:
        needs: test
        runs-on: ubuntu-latest
        steps: []
    shared:
        uses: ./.github/workflows/x.yml
`;

test('puts the fuse first and makes the first jobs wait for it', () => {
  const { text, notes } = guardWorkflow(wf(CI));
  assert.equal(
    text,
    CI.replace(
      'jobs: # all of them\n',
      `jobs: # all of them
    fuse:
      runs-on: ubuntu-slim
      timeout-minutes: 3
      permissions:
        actions: read
        contents: read
        pull-requests: read
      steps:
        - uses: rajak73/pushfuse@v1

`,
    )
      .replace('name: Test\n', 'name: Test\n        needs: fuse\n')
      .replace('shared:\n', 'shared:\n        needs: fuse\n'),
  );
  assert.deepEqual(notes, []);
  assert.equal(guardWorkflow(wf(text)).edits.length, 0);
});

test('only guards workflows that branches can start', () => {
  const jobs = 'jobs:\n  a:\n    runs-on: ubuntu-latest\n    steps: []\n';
  const edits = (on: string) => guardWorkflow(wf(`on: ${on}\n${jobs}`)).edits.length;
  assert.equal(edits('schedule'), 0);
  assert.equal(edits('{ push: { branches: [main] } }'), 0);
  assert.equal(edits("{ push: { tags: ['v*'] } }"), 0);
  assert.equal(edits('{ push: { branches: [main, "release/**"] } }'), 2);
  assert.equal(edits('pull_request'), 2);
});

test('says what it can not guard', () => {
  const notes = (text: string) => guardWorkflow(wf(text)).notes.join('\n');
  const job = (lines: string) => `on: push\njobs:\n  a:\n${lines}    runs-on: ubuntu-latest\n    steps: []\n`;
  // GitHub ran all three after the fuse had failed: it reads status functions in any case, with spaces too.
  for (const cond of ['always()', 'Always()', '${{ !cancelled () }}']) assert.match(notes(job(`    if: ${cond}\n`)), /"a" runs even when/);
  assert.match(notes(job('    needs: ~\n')), /"a" has an empty needs: that we can not rewrite/);
  assert.match(notes('on: push\njobs:\n  fuse:\n    runs-on: ubuntu-latest\n    steps: []\n'), /already has a job named/);
  assert.match(notes('on: push\njobs:\n  a: { runs-on: ubuntu-latest, steps: [] }\n'), /"a" is written on one line/);
  assert.match(notes('on: { push: {}, workflow_call: {} }\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps: []\n'), /in the callers/);
});

test('leaves jobs that need another job alone, because GitHub skips every job below a failed one', () => {
  // Checked on GitHub: with the fuse failed, build ran and the jobs below it were skipped.
  const text = `on: push
jobs:
  build:
    if: always()
    runs-on: ubuntu-latest
    steps: []
  test:
    needs: build
    strategy:
      matrix:
        node: [22, 24]
    runs-on: ubuntu-latest
    steps: []
  lint:
    strategy:
      matrix:
        node: [22, 24]
    runs-on: ubuntu-latest
    steps: []
  report:
    needs: [lint, test]
    uses: ./.github/workflows/report.yml
`;
  const { edits, notes } = guardWorkflow(wf(text));
  assert.deepEqual(
    edits.slice(1).map((e) => [e.line, e.why]),
    [
      [5, 'job "build" waits for the fuse'],
      [18, 'job "lint" waits for the fuse'],
    ],
  );
  assert.deepEqual(notes, ['job "build" runs even when an earlier job fails, so a blown fuse does not stop it']);
});

test('gives the fuse to a job whose needs list is empty, because GitHub starts it at once', async (t) => {
  const text = 'on: push\njobs:\n  a:\n    needs: [ ]  # none yet\n    runs-on: ubuntu-latest\n    steps: []\n';
  const guarded = guardWorkflow(wf(text)).text;
  assert.match(guarded, /\n {4}needs: fuse {2}# none yet\n {4}runs-on:/);
  assert.equal(guardWorkflow(wf(guarded)).edits.length, 0);

  const crlf = guardWorkflow(wf(text.replaceAll('\n', '\r\n'))).text;
  assert.equal(crlf, guarded.replaceAll('\n', '\r\n'));

  const { work } = gitRepo(t, { '.github/workflows/ci.yml': text });
  const { out } = await cli(['guard'], work);
  assert.match(out, /line 4: job "a" waits for the fuse\n {2}- {5}needs: \[ \] {2}# none yet\n {2}\+ {5}needs: fuse {2}# none yet\n/);
});

test('changes files only with --write', async (t) => {
  const { work, git } = gitRepo(t, { '.github/workflows/ci.yml': CI });
  assert.match((await cli(['guard'], work)).out, /pushfuse guard --write/);
  assert.equal(git('status', '--short'), '');
  assert.match((await cli(['guard', '--write'], work)).out, /Changed 1 file\. Commit it/);
  assert.equal(git('diff', '--numstat').split('\t')[1], '0');
  assert.match((await cli(['guard'], work)).out, /Nothing to guard/);
});

test('guard leaves an unsafe workflow alone and changes the other files', async (t) => {
  const unsafe = `on: pull_request
jobs:
  a: &base
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps: [{ run: echo }]
  b: *base
`;
  const { work } = gitRepo(t, {
    '.github/workflows/a.yml': unsafe,
    '.github/workflows/b.yml': CI,
  });
  const r = await cli(['guard', '--write'], work);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /a\.yml[\s\S]*not changed: .*safely/);
  assert.match(r.out, /Changed 1 file\./);
  assert.equal(readFileSync(join(work, '.github/workflows/a.yml'), 'utf8'), unsafe);
  assert.match(readFileSync(join(work, '.github/workflows/b.yml'), 'utf8'), /needs: fuse/);
});

test('guard without --write exits with 1 while a job has no fuse, so CI can check for it', async (t) => {
  const { work } = gitRepo(t, { '.github/workflows/ci.yml': CI });
  const pending = await cli(['guard'], work);
  assert.equal(pending.code, 1, pending.err);
  assert.match(pending.out, /Run pushfuse guard --write to change 1 file\./);
  assert.equal((await cli(['guard', '--write'], work)).code, 0);
  const done = await cli(['guard'], work);
  assert.equal(done.code, 0, done.err);
  assert.match(done.out, /Nothing to guard\./);
});
