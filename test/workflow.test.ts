import assert from 'node:assert/strict';
import { test } from 'node:test';
import { priceRunner } from '@pushfuse/core/pricing';
import { burstCost, expectedCost, history, plainName, lowestCost, worstCost } from '../src/estimate.ts';
import { scan } from '../src/scan.ts';
import { cancelsOldRuns, expandMatrix, jobsForPush } from '../src/workflow.ts';
import { wf } from './helpers.ts';

const pr = { branch: 'feature/x', defaultBranch: 'main', pullRequest: true };
const jobs = (...texts: string[]) => jobsForPush({ workflows: texts.map((t, i) => wf(t, `w${i}.yml`)), errors: [] }, pr, { repository: 'me/app' });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

const pick = ({ usdPerMinute, guessed, standard, selfHosted }: ReturnType<typeof priceRunner>) => ({ usdPerMinute, guessed, standard, selfHosted });

test('prices runners from their labels', () => {
  const usd = (...l: string[]) => priceRunner(l).usdPerMinute;
  assert.equal(usd('ubuntu-latest'), 0.006);
  assert.equal(usd('ubuntu-slim'), 0.002);
  assert.equal(usd('ubuntu-24.04-arm'), 0.005);
  assert.equal(usd('windows-2025'), 0.01);
  assert.equal(usd('macos-15'), 0.062);
  assert.equal(usd('macos-15-xlarge'), 0.102);
  assert.equal(usd('macos-15-large'), 0.077);
  assert.equal(usd('ubuntu-latest-16-cores'), 0.042);
  assert.equal(usd('self-hosted', 'linux'), 0);
  assert.equal(usd('depot-ubuntu-24.04-8'), 0);
  // A name GitHub does not price is not a standard runner, so it is never free in a public repository.
  assert.deepEqual(pick(priceRunner(['our-big-box'])), { usdPerMinute: 0.006, guessed: true, standard: false, selfHosted: false });
  assert.deepEqual(pick(priceRunner(['windows', 'our-big-box'])), { usdPerMinute: 0.01, guessed: true, standard: false, selfHosted: false });
});

test('prices GPU labels as billable larger runners', () => {
  const linux = priceRunner(['linux-gpu-4-core']);
  assert.equal(linux.usdPerMinute, 0.052);
  assert.equal(linux.standard, false);
  assert.equal(priceRunner(['windows-gpu-4-cores']).usdPerMinute, 0.102);

  const inferred = priceRunner(['gpu-t4']);
  assert.equal(inferred.usdPerMinute, 0.052);
  assert.equal(inferred.guessed, true);
  assert.equal(inferred.standard, false);
  assert.equal(priceRunner(['windows', 'gpu-t4']).usdPerMinute, 0.102);
  assert.equal(priceRunner(['linux-gpu-8-core']).usdPerMinute, inferred.usdPerMinute);
  assert.equal(priceRunner(['self-hosted', 'linux-gpu-4-core']).usdPerMinute, 0);
});

test('distinguishes the standard Windows ARM runner from the 2-core larger runner', () => {
  const larger = priceRunner(['windows-arm-2-core']);
  const standard = priceRunner(['windows-11-arm']);
  assert.equal(larger.usdPerMinute, 0.008);
  assert.equal(larger.standard, false);
  assert.equal(standard.usdPerMinute, 0.01);
  assert.equal(standard.standard, true);
});

test('expands a matrix with include and exclude like the example in the GitHub docs', () => {
  const combos = expandMatrix(
    {
      fruit: ['apple', 'pear'],
      animal: ['cat', 'dog'],
      include: [{ color: 'green' }, { color: 'pink', animal: 'cat' }, { fruit: 'apple', shape: 'circle' }, { fruit: 'banana' }, { fruit: 'banana', animal: 'cat' }],
    },
    {},
  );
  assert.deepEqual(combos, [
    { fruit: 'apple', animal: 'cat', color: 'pink', shape: 'circle' },
    { fruit: 'apple', animal: 'dog', color: 'green', shape: 'circle' },
    { fruit: 'pear', animal: 'cat', color: 'pink' },
    { fruit: 'pear', animal: 'dog', color: 'green' },
    { fruit: 'banana' },
    { fruit: 'banana', animal: 'cat' },
  ]);
  assert.equal(expandMatrix({ os: ['a', 'b'], n: [1, 2], exclude: [{ os: 'a', n: 1 }] }, {}).length, 3);
  assert.equal(expandMatrix({ include: [{ a: 1 }, { a: 2 }] }, {}).length, 2);
  assert.equal(expandMatrix(undefined, {}).length, 1);
});

test('adds up a push: matrix, time limits, rounding and both events', () => {
  const list = jobs(`
on: [push, pull_request]
jobs:
  test:
    runs-on: \${{ matrix.os }}
    timeout-minutes: 10
    strategy: { matrix: { os: [ubuntu-latest, macos-latest] } }
    steps: []
  lint:
    runs-on: ubuntu-latest
    steps: []
`);
  assert.equal(list.length, 6);
  near(worstCost(list, {}), 2 * (10 * 0.006 + 10 * 0.062 + 360 * 0.006));
  near(lowestCost(list, {}), 2 * (0.006 + 0.062 + 0.006));
  near(expectedCost(list, { assumeMinutes: 2.5 }), 2 * 3 * (0.006 + 0.062 + 0.006));
  near(worstCost(list, { publicRepo: true }), 0);
  const seen = { '.github/workflows/w0.yml::lint': { average: 30, longest: 40, runs: 2 } };
  near(expectedCost(list, { assumeMinutes: 1, durations: seen }), 2 * (0.006 + 0.062 + 30 * 0.006));
});

test('prices a mixed runner matrix and counts only hosted machines in the timeout finding', () => {
  for (const runners of ['[[self-hosted, linux, x64], ubuntu-latest]', '[ubuntu-latest, [self-hosted, linux, x64]]']) {
    const workflow = wf(`
on: push
jobs:
  test:
    runs-on: \${{ matrix.runner }}
    strategy: { matrix: { runner: ${runners} } }
    steps: []
`);
    const result = scan({ workflows: [workflow], errors: [] }, { scenario: pr, pushes: 1, gap: 1 });
    assert.equal(result.jobs.length, 2);
    const self = result.jobs.find((job) => job.runner.selfHosted);
    assert.equal(self?.runner.label, 'self-hosted, linux, x64');
    assert.equal(self.runner.usdPerMinute, 0);
    assert.equal(result.jobs.find((job) => !job.runner.selfHosted)?.runner.usdPerMinute, 0.006);
    near(result.perPush.worst, 2.16);
    const timeouts = result.findings.filter((f) => f.problem.includes('no timeout-minutes'));
    assert.equal(timeouts.length, 1);
    near(timeouts[0]!.usd!, 2.16);
    assert.doesNotMatch(timeouts[0]!.problem, /each of/);
    assert.ok(!result.findings.some((f) => f.problem.includes('guess')));
  }
});

test('resolves include-only labels and nested runner maps just like literal runs-on', () => {
  const list = jobs(`
on: push
jobs:
  include:
    runs-on: \${{ matrix.os }}
    strategy: { matrix: { include: [{ os: [self-hosted, linux] }] } }
  nested:
    runs-on: \${{ matrix.Target.runner }}
    strategy:
      matrix:
        target:
          - runner: { group: builders, labels: [self-hosted, x64] }
          - runner: { labels: windows-latest }
  literal:
    runs-on: { group: builders, labels: [self-hosted, x64] }
`);
  assert.equal(list[0]!.runner.selfHosted, true);
  assert.deepEqual(list[1]!.runner, list[3]!.runner);
  assert.equal(list[2]!.runner.usdPerMinute, 0.01);
});

test('leaves partial references and unsupported matrix values unresolved', () => {
  const list = jobs(`
on: push
jobs:
  partial:
    runs-on: prefix-\${{ matrix.runner }}
    strategy: { matrix: { runner: [[self-hosted, linux]] } }
  unsupported:
    runs-on: \${{ matrix.runner }}
    strategy: { matrix: { runner: [{ other: abc }, [self-hosted, 1]] } }
`);
  assert.equal(list.length, 3);
  assert.ok(list.every((job) => job.runner.guessed && !job.runner.selfHosted));
});

test('leaves out jobs that a condition rules out, and the jobs that need them', () => {
  const list = jobs(`
on: pull_request
jobs:
  a: { runs-on: ubuntu-latest, if: "github.event_name == 'push'", steps: [] }
  b: { runs-on: ubuntu-latest, needs: a, steps: [] }
  c: { runs-on: ubuntu-latest, needs: [a, b], if: always(), steps: [] }
  d: { runs-on: ubuntu-latest, if: "github.repository == 'other/app'", steps: [] }
  e: { runs-on: ubuntu-latest, if: needs.x.outputs.y == 'true', steps: [] }
`);
  assert.deepEqual(list.map((j) => [j.jobId, j.maybe]), [['c', false], ['e', true]]);
});

test('follows local reusable workflows and workflow_run chains', () => {
  const list = jobs(
    `
name: CI
on: pull_request
jobs:
  call:
    uses: ./.github/workflows/w1.yml
    with: { os: windows-latest }
    strategy: { matrix: { n: [1, 2] } }
  far: { uses: org/repo/.github/workflows/x.yml@v1 }
`,
    `
on: { workflow_call: { inputs: { os: { type: string, default: ubuntu-latest } } } }
jobs: { inner: { runs-on: "\${{ inputs.os }}", steps: [] } }
`,
    `
on: { workflow_run: { workflows: [CI], types: [completed] } }
jobs: { after: { runs-on: ubuntu-slim, steps: [] } }
`,
  );
  assert.deepEqual(list.map((j) => [j.jobId, j.runner.label, j.external]), [
    ['inner', 'windows-latest', false],
    ['inner', 'windows-latest', false],
    ['far', 'org/repo/.github/workflows/x.yml@v1', true],
    ['after', 'ubuntu-slim', false],
  ]);
  assert.equal(list[3]!.timeout, 15);
});

test('workflow_run filters on the branch of the triggering run', () => {
  const ci = wf(`
name: CI
on:
  push: { branches: [main] }
  pull_request:
jobs: { test: { runs-on: ubuntu-latest, steps: [] } }
`);
  const run = (filter: string, branch: string) => {
    const deploy = wf(`
on:
  workflow_run:
    workflows: [CI]
    types: [completed]
    ${filter}
jobs: { deploy: { runs-on: macos-latest, steps: [] } }
`, 'deploy.yml');
    return jobsForPush({ workflows: [ci, deploy], errors: [] }, { ...pr, branch }).map((j) => j.jobId);
  };
  assert.deepEqual(run("branches-ignore: ['feature/**']", 'feature/x'), ['test']);
  assert.deepEqual(run("branches-ignore: ['feature/**']", 'fix/y'), ['test', 'deploy']);
  assert.deepEqual(run('branches: [main]', 'feature/x'), ['test']);
  assert.deepEqual(run('branches: [main]', 'main'), ['test', 'deploy']);
});

test('two workflows that start each other do not loop forever', () => {
  const loop = (name: string, other: string) =>
    `{ name: ${name}, on: { push: {}, workflow_run: { workflows: [${other}] } }, jobs: { j: { runs-on: ubuntu-latest, steps: [] } } }`;
  assert.equal(jobs(loop('A', 'B'), loop('B', 'A')).length, 4);
});

test('knows when a new push cancels the old run', () => {
  const on = { 'github.event_name': 'pull_request', 'github.ref': 'refs/pull/1/merge', 'github.head_ref': 'x' };
  const group = (g: string, cancel: unknown = true) => cancelsOldRuns({ group: g, 'cancel-in-progress': cancel }, on);
  assert.equal(group('${{ github.workflow }}-${{ github.ref }}'), true);
  assert.equal(group('${{ github.head_ref || github.run_id }}'), true);
  assert.equal(group('${{ github.sha }}'), false);
  assert.equal(group('ci-${{ github.run_id }}'), false);
  assert.equal(group('ci', false), false);
  assert.equal(group('ci', "${{ github.event_name == 'pull_request' }}"), true);
  assert.equal(group('ci', "${{ github.event_name == 'push' }}"), false);
  assert.equal(cancelsOldRuns('ci', on), false);
  assert.equal(cancelsOldRuns({ group: '${{ github.head_ref || github.run_id }}', 'cancel-in-progress': true }, { ...on, 'github.head_ref': '' }), false);
});

test('finds the run times of jobs with a matrix value in the name, and of called workflows', () => {
  assert.equal(plainName('call (1) / test (ubuntu-latest, 22)'), 'call / test');
  const seen = {
    'a.yml::Test on ubuntu': { average: 10, longest: 20, runs: 1 },
    'a.yml::Test on macos': { average: 40, longest: 50, runs: 2 },
    'a.yml::call / inner': { average: 7, longest: 8, runs: 1 },
  };
  assert.deepEqual(history(seen, 'a.yml', ['Test on ${{ matrix.os }}']), { average: 30, longest: 50, runs: 3 });
  assert.equal(history(seen, 'b.yml', ['Test on ${{ matrix.os }}']), undefined);
  assert.equal(history(seen, undefined, ['inner'])?.longest, 8);
  const list = jobs(
    'on: push\njobs: { call: { uses: ./.github/workflows/w1.yml } }',
    'on: workflow_call\njobs: { inner: { name: "In (${{ matrix.n }})", runs-on: ubuntu-latest, strategy: { matrix: { n: [1, 2] } }, steps: [] } }',
  );
  near(expectedCost(list, { durations: { '.github/workflows/w0.yml::call / In': { average: 12, longest: 12, runs: 1 } } }), 2 * 12 * 0.006);
});

test('a burst bills cancelled runs only until the next push', () => {
  const text = (extra: string) => `
on: pull_request
${extra}
jobs: { t: { runs-on: ubuntu-latest, timeout-minutes: 60, steps: [] } }
`;
  const worst = (list: ReturnType<typeof jobs>) => burstCost(list, 10, 5, (j) => j.timeout, {});
  near(worst(jobs(text(''))), 10 * 60 * 0.006);
  near(worst(jobs(text('concurrency: { group: "${{ github.ref }}", cancel-in-progress: true }'))), (9 * 5 + 60) * 0.006);
});
