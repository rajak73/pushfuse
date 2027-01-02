// Where the dollars come from: the versioned price list, the source every figure names, and the report as CSV.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRICE_LIST, priceRunner } from '@pushfuse/core/pricing';
import { basis, sourceNote } from '@pushfuse/core/sources';
import { type RunWithJobs, buildReport, jobCosts, reportCsv } from '../src/report.ts';
import { NOW, cli, fakeGitHub, makeJob, makeRun, routes, runAction, tempDir, write } from './helpers.ts';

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

/** Cells as a spreadsheet reads them, after RFC 4180 quoting. */
function parseCsv(text: string): string[][] {
  assert.ok(text.endsWith('\n') && !text.includes('\r\n'), 'lines end with a bare newline, the last one too');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') {
      row.push(cell);
      cell = '';
      if (c === '\n') {
        rows.push(row);
        row = [];
      }
    } else cell += c;
  }
  return rows;
}

const COLUMNS = [
  'started_at', 'repository', 'workflow', 'workflow_path', 'run_id', 'run_attempt', 'event', 'branch', 'head_repository', 'actor',
  'job', 'runner', 'minutes', 'usd', 'outdated_minutes', 'outdated_usd', 'source', 'prices', 'agent', 'agent_confidence', 'agent_evidence',
];

const records = (csv: string): Record<string, string>[] => {
  const [header, ...rows] = parseCsv(csv);
  assert.deepEqual(header, COLUMNS);
  for (const row of rows) assert.equal(row.length, COLUMNS.length, row.join('|'));
  return rows.map((row) => Object.fromEntries(COLUMNS.map((name, i) => [name, row[i]!])));
};

const add = (rows: Record<string, string>[], column: string): number => rows.reduce((s, r) => s + Number(r[column]), 0);

const history = (): RunWithJobs[] => [
  // Replaced 5 minutes into its 20 by run 2, so 15 minutes were for nothing.
  { run: makeRun(1, 60, { name: 'Build, "fast"' }), jobs: [makeJob(60, 20), makeJob(60, 0, { conclusion: 'skipped' })] },
  { run: makeRun(2, 55), jobs: [makeJob(55, 9.2, { labels: ['macos-latest'] })] },
  { run: makeRun(3, 50, { head_branch: '=HYPERLINK("https://example.com")', run_attempt: 2 }), jobs: [makeJob(50, 3, { name: '-lint' })] },
  // Self-hosted and never-started jobs are not billed, so they get no line.
  { run: makeRun(4, 40, { head_branch: 'main', event: 'schedule', name: 'Nightly' }), jobs: [makeJob(40, 2, { labels: ['self-hosted'] })] },
  { run: makeRun(5, 30, { head_branch: 'other' }), jobs: [makeJob(30, 1, { status: 'queued', started_at: null })] },
];

test('the CSV has a line per billed job, and its columns add up to the report', () => {
  const report = buildReport(history(), false, NOW);
  const rows = records(reportCsv(jobCosts(history(), false, NOW), 'me/app'));
  assert.deepEqual(rows.map((r) => [r.run_id, r.minutes]), [['1', '20'], ['2', '10'], ['3', '3']]);
  assert.equal(add(rows, 'minutes'), report.total.minutes);
  assert.equal(add(rows, 'outdated_minutes'), report.outdated.minutes);
  assert.equal(Math.round(add(rows, 'usd') * 100), Math.round(report.total.usd * 100));
  assert.equal(Math.round(add(rows, 'outdated_usd') * 100), Math.round(report.outdated.usd * 100));
  assert.deepEqual(rows[1], {
    started_at: makeJob(55, 9.2).started_at,
    repository: 'me/app',
    workflow: 'CI',
    workflow_path: '.github/workflows/ci.yml',
    run_id: '2',
    run_attempt: '1',
    event: 'push',
    branch: 'feature/x',
    head_repository: 'me/app',
    actor: 'bot',
    job: 'test',
    runner: 'macos-latest',
    minutes: '10',
    usd: '0.62',
    outdated_minutes: '0',
    outdated_usd: '0',
    source: 'measured',
    prices: PRICE_LIST.version,
    agent: 'unknown',
    agent_confidence: 'unknown',
    agent_evidence: 'unknown: nothing points to an agent.',
  });
  assert.equal(rows[0]!.workflow, 'Build, "fast"');
  assert.equal(rows[0]!.outdated_minutes, '15');
  assert.equal(rows[2]!.run_attempt, '2');
});

test('the report and the CSV say which agent each run is for, and what shows it', async (t) => {
  const trailer = 'Fix\n\nCo-Authored-By: Claude <noreply@anthropic.com>';
  const runs = [
    // The Copilot coding agent's run, started again by the person who approved it.
    makeRun(1, 60, { actor: { login: 'Copilot' }, triggering_actor: { login: 'sam-example' }, head_branch: 'copilot/fix' }),
    makeRun(2, 50, { actor: { login: 'sam-example' }, head_branch: 'claude/x', head_commit: { message: trailer, author: { email: '209825114+claude[bot]@users.noreply.github.com' } } }),
    // Claude's trailer on a Codex branch: two agents, so unknown, counted apart from runs where nothing points to one.
    makeRun(3, 40, { actor: { login: 'sam-example' }, head_branch: 'codex/y', head_commit: { message: trailer, author: null } }),
    makeRun(4, 30, { actor: { login: 'sam-example' }, head_commit: { message: 'x', author: { email: 'sam@example.com' } } }),
    makeRun(5, 20, { actor: { login: 'sam-example' }, head_commit: null }),
    // A person's run, started again by an app.
    makeRun(6, 10, { actor: { login: 'sam-example' }, triggering_actor: { login: 'rerun-bot[bot]' }, head_branch: 'main' }),
  ];
  const history: RunWithJobs[] = runs.map((run) => ({ run, jobs: [makeJob(Math.round((NOW - Date.parse(run.created_at)) / 60_000), 10)] }));
  const report = buildReport(history, false, NOW);
  assert.deepEqual(
    report.agents.map((l) => [l.name, l.agent, l.confidence, l.runs, l.evidence.join(' ')]),
    [
      ['unknown', null, 'unknown', 2, ''],
      ['copilot, confirmed', 'copilot', 'confirmed', 1, 'actor branch'],
      ['claude, likely', 'claude', 'likely', 1, 'branch commit-author co-author'],
      ['unknown', null, 'unknown', 1, 'branch co-author'],
      ['rerun-bot[bot], confirmed', 'rerun-bot[bot]', 'confirmed', 1, 'triggering-actor'],
    ],
  );
  const rows = records(reportCsv(jobCosts(history, false, NOW), 'me/app'));
  assert.deepEqual(rows.map((r) => [r.run_id, r.agent, r.agent_confidence]), [
    ['1', 'copilot', 'confirmed'],
    ['2', 'claude', 'likely'],
    ['3', 'unknown', 'unknown'],
    ['4', 'unknown', 'unknown'],
    ['5', 'unknown', 'unknown'],
    ['6', 'rerun-bot[bot]', 'confirmed'],
  ]);
  assert.equal(rows[0]!.agent_evidence, 'copilot, confirmed: the run was started by Copilot. Also seen: the branch is copilot/fix.');
  assert.equal(rows[2]!.agent_evidence, 'unknown: the evidence points to more than one agent: the branch is codex/y and a commit is co-authored by noreply@anthropic.com.');
  // A person's login is in the actor column, as GitHub shows it, and never in the agent's.
  for (const row of rows) assert.doesNotMatch(`${row.agent}${row.agent_evidence}`, /sam/);

  const { url } = await fakeGitHub(t, routes(runs, Object.fromEntries(history.map((h) => [h.run.id, h.jobs]))));
  const text = await cli(['report', '--repo', 'me/app'], tempDir(t), { GITHUB_API_URL: url, GITHUB_TOKEN: 't' });
  assert.match(text.out, /By agent\n {2}unknown +2 runs +20 min +\$0\.12 +nothing points to an agent\n {2}copilot, confirmed +1 run +10 min +\$0\.06 +from actor, branch\n/);
  assert.match(text.out, /"pushfuse report --csv" says what shows the agent of each run\./);
});

test('a CSV cell that a spreadsheet would run as a formula stays text', () => {
  const names = ['=1+2', '+1', '-1', '@SUM(A1)', '\tx', '\rx', 'a,b', 'say "hi"', 'plain'];
  const jobs = names.map((name) => makeJob(10, 1, { name }));
  const csv = reportCsv(jobCosts([{ run: makeRun(1, 10, { head_branch: '@main' }), jobs }], false, NOW), 'me/app');
  assert.match(csv, /,"say ""hi""",/);
  const rows = records(csv);
  assert.deepEqual(rows.map((r) => r.job), ["'=1+2", "'+1", "'-1", "'@SUM(A1)", "'\tx", "'\rx", 'a,b', 'say "hi"', 'plain']);
  assert.equal(rows[0]!.branch, "'@main");
});

test('report --csv adds up to report --json, and the two do not mix', async (t) => {
  const { url } = await fakeGitHub(t, routes(history().map((h) => h.run), Object.fromEntries(history().map((h) => [h.run.id, h.jobs]))));
  const env = { GITHUB_API_URL: url, GITHUB_TOKEN: 't' };
  const dir = tempDir(t);
  const csv = await cli(['report', '--repo', 'me/app', '--csv'], dir, env);
  assert.equal(csv.code, 0, csv.err);
  const report = JSON.parse((await cli(['report', '--repo', 'me/app', '--json'], dir, env)).out);
  const rows = records(csv.out);
  assert.equal(rows.length, 3);
  assert.equal(add(rows, 'minutes'), report.total.minutes);
  assert.equal(Math.round(add(rows, 'usd') * 100), Math.round(report.total.usd * 100));

  const both = await cli(['report', '--repo', 'me/app', '--csv', '--json'], dir, env);
  assert.equal(both.code, 2);
  assert.match(both.err, /choose --json or --csv, not both/);
});

test('report says its dollars are measured, and from which price list', async (t) => {
  const { url } = await fakeGitHub(t, routes([makeRun(1, 60)], { 1: [makeJob(60, 12)] }));
  const env = { GITHUB_API_URL: url, GITHUB_TOKEN: 't' };
  const dir = tempDir(t);
  const text = await cli(['report', '--repo', 'me/app'], dir, env);
  assert.match(text.out, /12 minutes, \$0\.07 measured\n/);
  assert.match(text.out, /Dollars are measured: how long the jobs GitHub ran took, at GitHub's list prices of \d{4}-\d\d-\d\d/);
  assert.match(text.out, /GitHub's invoice has the final word: "pushfuse reconcile" compares the two\./);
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
