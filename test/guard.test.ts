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
        - uses: rajak73/pushfuse@main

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
  assert.match(notes('on: push\njobs:\n  a:\n    if: always()\n    runs-on: ubuntu-latest\n    steps: []\n'), /"a" runs even when/);
  assert.match(notes('on: push\njobs:\n  fuse:\n    runs-on: ubuntu-latest\n    steps: []\n'), /already has a job named/);
  assert.match(notes('on: push\njobs:\n  a: { runs-on: ubuntu-latest, steps: [] }\n'), /"a" is written on one line/);
  assert.match(notes('on: { push: {}, workflow_call: {} }\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps: []\n'), /in the callers/);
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
