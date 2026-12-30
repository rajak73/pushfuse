import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scan } from '../src/scan.ts';
import { wf } from './helpers.ts';

function macFindings(runner: string) {
  const workflow = wf(`
on: push
jobs:
  build:
    runs-on: ${runner}
    timeout-minutes: 10
    steps:
      - run: echo hello
`);
  const result = scan({ workflows: [workflow], errors: [] }, {
    scenario: { branch: 'main', defaultBranch: 'main', pullRequest: false },
    pushes: 1,
    gap: 5,
  });
  assert.equal(result.jobs.length, 1);
  return result.findings.filter((finding) => finding.problem.includes('macOS'));
}

for (const runner of ['ubuntu-latest-64-cores', 'windows-latest-16-cores', '[self-hosted, macos-15]']) {
  test(`does not flag ${runner} as hosted macOS`, () => {
    assert.equal(macFindings(runner).length, 0);
  });
}

for (const runner of ['macos-latest', 'macos-15-large', 'macos-15-xlarge', 'macOS-15']) {
  test(`flags ${runner} as hosted macOS`, () => {
    assert.equal(macFindings(runner).length, 1);
  });
}

test('only counts macOS costs in a mixed runner matrix', () => {
  const workflow = wf(`
on: push
jobs:
  build:
    strategy:
      matrix:
        os: [ubuntu-latest-64-cores, macos-latest]
    runs-on: \${{ matrix.os }}
    timeout-minutes: 10
    steps:
      - run: echo hello
`);
  const result = scan({ workflows: [workflow], errors: [] }, {
    scenario: { branch: 'main', defaultBranch: 'main', pullRequest: false },
    pushes: 1,
    gap: 5,
  });
  assert.equal(result.jobs.length, 2);
  const macs = result.findings.filter((finding) => finding.problem.includes('macOS'));
  assert.deepEqual(macs.map((finding) => finding.usd), [0.62]);
});
