import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventsFor, matchesFilter, runsPerDay } from '../src/triggers.ts';

test('matches filter patterns the way GitHub documents them', () => {
  const cases: [string[], string, boolean][] = [
    [['*'], 'main', true],
    [['*'], 'feature/a', false],
    [['**'], 'feature/a', true],
    [['feature/**'], 'feature/a/b', true],
    [['feature/*'], 'feature/a/b', false],
    [['v[12].[0-9]+.[0-9]+'], 'v1.10.1', true],
    [['v2*'], 'v2.0', true],
    [['**.js'], 'src/js/app.js', true],
    [['*.js'], 'src/app.js', false],
    [['docs/**'], 'docs/a/b.md', true],
    [['**/README.md'], 'README.md', true],
    [['*.jsx?'], 'page.js', true],
    [['releases/**', '!releases/**-alpha'], 'releases/10-alpha', false],
    [['!a', '**'], 'a', true],
    [['a.b'], 'axb', false],
  ];
  for (const [patterns, value, want] of cases) assert.equal(matchesFilter(patterns, value), want, `${patterns} ${value}`);
});

const pr = { branch: 'feature/x', defaultBranch: 'main', pullRequest: true };

test('works out which events a push sets off', () => {
  assert.deepEqual(eventsFor('push', pr), ['push']);
  assert.deepEqual(eventsFor(['push', 'pull_request'], pr), ['push', 'pull_request']);
  assert.deepEqual(eventsFor({ push: { branches: ['main'] }, pull_request: null }, pr), ['pull_request']);
  assert.deepEqual(eventsFor({ push: { branches: ['main'] }, pull_request: null }, { ...pr, branch: 'main' }), ['push']);
  assert.deepEqual(eventsFor({ push: { tags: ['v*'] } }, pr), []);
  assert.deepEqual(eventsFor({ pull_request: { types: ['closed'] } }, pr), []);
  assert.deepEqual(eventsFor({ pull_request: { branches: ['release/**'] } }, pr), []);
  assert.deepEqual(eventsFor({ schedule: [{ cron: '0 0 * * *' }] }, pr), []);
  assert.deepEqual(eventsFor({ push: { 'branches-ignore': 'feature/**' } }, pr), []);
});

test('works out what a pushed tag sets off', () => {
  const tag = { ...pr, pullRequest: false, tag: 'v1.2.0', files: ['docs/a.md'] };
  assert.deepEqual(eventsFor('push', tag), ['push']);
  assert.deepEqual(eventsFor({ push: { tags: ['v*'] } }, tag), ['push']);
  assert.deepEqual(eventsFor({ push: { tags: ['beta-*'] } }, tag), []);
  assert.deepEqual(eventsFor({ push: { 'tags-ignore': ['v1.*'] } }, tag), []);
  assert.deepEqual(eventsFor({ push: { branches: ['**'] } }, tag), []);
  assert.deepEqual(eventsFor({ push: { paths: ['src/**'] } }, tag), ['push']);
  assert.deepEqual(eventsFor(['pull_request', 'release'], tag), []);
});

test('path filters use the files of the push, and of the pull request', () => {
  const on = { push: { 'paths-ignore': ['docs/**'] }, pull_request: { paths: ['src/**'] } };
  assert.deepEqual(eventsFor(on, { ...pr, files: ['docs/a.md'], prFiles: ['docs/a.md', 'src/a.ts'] }), ['pull_request']);
  assert.deepEqual(eventsFor(on, { ...pr, files: ['docs/a.md', 'x'], prFiles: ['x'] }), ['push']);
  assert.deepEqual(eventsFor(on, pr), ['push', 'pull_request']);
});

test('counts how often a schedule fires', () => {
  assert.equal(runsPerDay('0 0 * * *'), 1);
  assert.equal(runsPerDay('*/5 * * * *'), 288);
  assert.equal(runsPerDay('0,30 9-17 * * 1-5'), 18);
  assert.equal(runsPerDay('7 */6 * * *'), 4);
});
