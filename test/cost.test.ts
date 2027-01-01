// Where the dollars come from: the versioned price list, the source every figure names, and the report as CSV.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRICE_LIST, priceRunner } from '../src/pricing.ts';
import { basis, sourceNote } from '../src/sources.ts';
import { cli, fakeGitHub, makeJob, makeRun, routes, runAction, tempDir, write } from './helpers.ts';

const SIZES = [1, 2, 4, 8, 16, 32, 64, 96];

/**
 * Every price list pushfuse has shipped. A published list never changes, because stored costs name the version
 * they were worked out with: a new price goes in a new version, added below, and PRICE_LIST names it.
 */
const PUBLISHED: Record<string, { named: Record<string, number>; cores: Record<string, number[]> }> = {
  '2026-12-30': {
    named: {
      'ubuntu-latest': 0.006,
      'ubuntu-24.04': 0.006,
      'ubuntu-slim': 0.002,
      'ubuntu-24.04-arm': 0.005,
      'windows-latest': 0.01,
      'windows-2025': 0.01,
      'windows-11-arm': 0.01,
      'macos-latest': 0.062,
      'macos-15-large': 0.077,
      'macos-15-xlarge': 0.102,
      'gpu-linux': 0.052,
      'gpu-windows': 0.102,
      'my-runner': 0.006,
      'my-windows-runner': 0.01,
      'self-hosted': 0,
    },
    // Larger runners by core count, in the order of SIZES. A size GitHub does not sell is priced as a guess.
    cores: {
      linux: [0.002, 0.006, 0.012, 0.022, 0.042, 0.082, 0.162, 0.252],
      'linux-arm': [0.006, 0.005, 0.008, 0.014, 0.026, 0.05, 0.098, 0.006],
      windows: [0.01, 0.01, 0.022, 0.042, 0.082, 0.162, 0.322, 0.552],
      'windows-arm': [0.01, 0.008, 0.014, 0.026, 0.05, 0.098, 0.194, 0.01],
    },
  },
};

test('the prices are the ones published under the price list version', () => {
  const published = PUBLISHED[PRICE_LIST.version];
  assert.ok(published, `price list ${PRICE_LIST.version} is not in PUBLISHED`);
  const price = (label: string): number => priceRunner([label]).usdPerMinute;
  const named = Object.fromEntries(Object.keys(published.named).map((label) => [label, price(label)]));
  const cores = Object.fromEntries(Object.keys(published.cores).map((family) => [family, SIZES.map((n) => price(`${family}-${n}-cores`))]));
  assert.deepEqual({ named, cores }, published, 'a price changed, so it needs a new price list version');
});

test('every cost names its source, and only our own figures name a price list', () => {
  assert.deepEqual(basis('estimated'), { source: 'estimated', prices: PRICE_LIST.version });
  assert.deepEqual(basis('measured'), { source: 'measured', prices: PRICE_LIST.version });
  assert.deepEqual(basis('invoiced'), { source: 'invoiced' });
  assert.equal(
    sourceNote('measured'),
    `Dollars are measured: how long the jobs GitHub ran took, at GitHub's list prices of ${PRICE_LIST.version}, before the usage your plan includes.`,
  );
  assert.equal(sourceNote('invoiced'), "Invoiced dollars come from GitHub's billing usage report.");
});

test('report says its dollars are measured, and from which price list', async (t) => {
  const { url } = await fakeGitHub(t, routes([makeRun(1, 60)], { 1: [makeJob(60, 12)] }));
  const env = { GITHUB_API_URL: url, GITHUB_TOKEN: 't' };
  const dir = tempDir(t);
  const text = await cli(['report', '--repo', 'me/app'], dir, env);
  assert.match(text.out, /12 minutes, \$0\.07 measured\n/);
  assert.match(text.out, /Dollars are measured: how long the jobs GitHub ran took, at GitHub's list prices of \d{4}-\d\d-\d\d/);
  assert.match(text.out, /before the usage your plan includes\. GitHub's invoice has the final word\.\n/);
  const json = JSON.parse((await cli(['report', '--repo', 'me/app', '--json'], dir, env)).out);
  assert.deepEqual(json.cost, { source: 'measured', prices: PRICE_LIST.version });
});

test('scan says its dollars are estimated, and from which price list', async (t) => {
  const dir = tempDir(t);
  write(dir, { '.github/workflows/ci.yml': 'on: push\njobs: { test: { runs-on: ubuntu-latest, timeout-minutes: 10, steps: [] } }\n' });
  const json = JSON.parse((await cli(['scan', '--json'], dir)).out);
  assert.deepEqual(json.cost, { source: 'estimated', prices: PRICE_LIST.version });
  // The key from before there were sources, kept for scripts that read it.
  assert.equal(json.pricesCheckedOn, PRICE_LIST.version);
  const text = await cli(['scan'], dir);
  assert.match(text.out, /Dollars are estimated: the jobs the workflow files start, at GitHub's list prices of \d{4}-\d\d-\d\d/);
});

test('the action says its dollars are measured whenever it shows dollars', async (t) => {
  const api = routes([makeRun(1, 5)], { 1: [makeJob(5, 4)] });
  const shown = await runAction(t, api);
  assert.match(shown.summary, /\| The repository in 24 hours \| \$0\.02 \|/);
  assert.match(shown.summary, /Dollars are measured: how long the jobs GitHub ran took/);

  // A public repository pays nothing for standard runners, so it shows no dollars, and no note about them.
  const free = await runAction(t, api, {}, { repository: { private: false } });
  assert.doesNotMatch(free.summary, /\$|Dollars are/);
});
