import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { cli, gitRepo } from './helpers.ts';

const CI = `name: CI
on: push
jobs:
  test:
    runs-on: ubuntu-latest
    steps: []
`;

test('init shows everything it would do, and does nothing without a yes', async (t) => {
  const { work, git } = gitRepo(t, { '.github/workflows/ci.yml': CI });
  const r = await cli(['init'], work);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /starts 1 job\./);
  assert.match(r.out, /\+ {5}timeout-minutes: 30/);
  assert.match(r.out, /\+ {5}needs: fuse/);
  assert.match(r.out, /Nothing was changed\. Run pushfuse init --yes/);
  assert.doesNotMatch(r.out, /Next: pushfuse fix/);
  assert.equal(git('status', '--short'), '');
  assert.equal(existsSync(join(work, '.git/hooks/pre-push')), false);
});

test('init --yes fixes and guards the workflow in one write, and arms the hook', async (t) => {
  const { work } = gitRepo(t, { '.github/workflows/ci.yml': CI });
  const r = await cli(['init', '--yes'], work);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Changed 1 file\./);
  assert.match(r.out, /Armed\./);
  assert.match(r.out, /make "fuse" a required check/);

  const text = readFileSync(join(work, '.github/workflows/ci.yml'), 'utf8');
  assert.match(text, /cancel-in-progress: true/);
  assert.match(text, /uses: rajak73\/pushfuse@main/);
  assert.match(text, /needs: fuse\n {4}runs-on: ubuntu-latest\n {4}timeout-minutes: 30/);
  assert.match(readFileSync(join(work, '.git/hooks/pre-push'), 'utf8'), /installed by pushfuse/);
  assert.doesNotMatch((await cli(['scan'], work)).out, /HIGH|MED/);

  const again = await cli(['init', '--yes'], work);
  assert.equal(again.code, 0, again.err);
  assert.match(again.out, /Nothing to add\.[\s\S]*Nothing to add\./);
  assert.doesNotMatch(again.out, /Changed/);
});

test('init still installs the hook if a workflow cannot be guarded safely', async (t) => {
  const unsafe = `on: pull_request
concurrency:
  group: ci
  cancel-in-progress: true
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
  const r = await cli(['init', '--yes'], work);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /a\.yml[\s\S]*not changed: .*safely/);
  assert.match(r.out, /Changed 1 file\./);
  assert.match(r.out, /Armed\./);
  assert.equal(readFileSync(join(work, '.github/workflows/a.yml'), 'utf8'), unsafe);
  const fixed = readFileSync(join(work, '.github/workflows/b.yml'), 'utf8');
  assert.match(fixed, /timeout-minutes: 30/);
  assert.match(fixed, /needs: fuse/);
  assert.match(readFileSync(join(work, '.git/hooks/pre-push'), 'utf8'), /installed by pushfuse/);
});
