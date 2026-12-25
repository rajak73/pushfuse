import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import type { Job, Run } from '../src/github.ts';
import { buildReport } from '../src/report.ts';
import { ACTION, type Route, cli, fakeGitHub, gitRepo, run, tempDir, write } from './helpers.ts';

const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();

const makeRun = (id: number, minutesAgo: number, extra: Partial<Run> = {}): Run => ({
  id,
  name: 'CI',
  path: '.github/workflows/ci.yml',
  head_branch: 'feature/x',
  head_sha: `sha${id}`,
  event: 'push',
  status: 'completed',
  conclusion: 'success',
  created_at: ago(minutesAgo),
  updated_at: ago(0),
  html_url: '',
  actor: { login: 'bot' },
  head_repository: { full_name: 'me/app' },
  ...extra,
});
const makeJob = (start: number, minutes: number, extra: Partial<Job> = {}): Job => ({
  name: 'test',
  labels: ['ubuntu-latest'],
  status: 'completed',
  conclusion: 'success',
  started_at: ago(start),
  completed_at: ago(start - minutes),
  ...extra,
});

function routes(runs: Run[], jobs: Record<number, Job[]>, more: Route = () => undefined): Route {
  return (url, method) => {
    const hit = more(url, method);
    if (hit) return hit;
    if (url.pathname === '/repos/me/app') return { body: { private: true } };
    if (url.pathname === '/repos/me/app/actions/runs') {
      const status = url.searchParams.get('status');
      const list = status ? runs.filter((r) => r.status === status) : runs;
      const page = Number(url.searchParams.get('page') ?? 1);
      return { body: { workflow_runs: list.slice((page - 1) * 100, page * 100) } };
    }
    const id = /\/actions\/runs\/(\d+)\/jobs$/.exec(url.pathname)?.[1];
    return id ? { body: { jobs: jobs[Number(id)] ?? [] } } : undefined;
  };
}

async function runAction(t: TestContext, route: Route, inputs: Record<string, string> = {}, event: object = {}) {
  const { url, calls } = await fakeGitHub(t, route);
  const dir = tempDir(t);
  write(dir, { 'event.json': JSON.stringify({ repository: { private: true }, ...event }), summary: '', output: '' });
  const env: NodeJS.ProcessEnv = {
    GITHUB_API_URL: url,
    GITHUB_REPOSITORY: 'me/app',
    GITHUB_REF_NAME: 'feature/x',
    GITHUB_SHA: 'sha1',
    GITHUB_EVENT_PATH: join(dir, 'event.json'),
    GITHUB_STEP_SUMMARY: join(dir, 'summary'),
    GITHUB_OUTPUT: join(dir, 'output'),
  };
  for (const [k, v] of Object.entries({ token: 't', 'override-label': 'pushfuse-override', ...inputs })) env[`INPUT_${k.toUpperCase()}`] = v;
  const result = await run(process.execPath, [ACTION], dir, env);
  return { ...result, calls, summary: readFileSync(join(dir, 'summary'), 'utf8'), output: readFileSync(join(dir, 'output'), 'utf8') };
}

test('the action holds under the limits and blows over them', async (t) => {
  const runs = [makeRun(1, 1), makeRun(2, 90), makeRun(3, 100, { head_branch: 'other' })];
  const jobs = { 1: [makeJob(1, 1)], 2: [makeJob(90, 9.5)], 3: [makeJob(100, 50)] };
  const ok = await runAction(t, routes(runs, jobs));
  assert.equal(ok.code, 0, ok.out);
  assert.equal(ok.output, 'blown=false\n');
  assert.match(ok.summary, /This branch in 24 hours \| \$0\.07 \| \$20\.00/);
  assert.match(ok.summary, /repository in 24 hours \| \$0\.37/);

  const blown = await runAction(t, routes(runs, jobs), { 'usd-per-branch-per-day': '0.05' });
  assert.equal(blown.code, 1);
  assert.equal(blown.output, 'blown=true\n');
  assert.match(blown.out, /::error title=Fuse blown::Stopped because this branch would reach \$0\.07/);
});

test('the action counts pushes, not workflows, and stops before reading any job', async (t) => {
  const runs = [makeRun(1, 1), makeRun(2, 2, { head_sha: 'sha1' }), makeRun(3, 5), makeRun(4, 8)];
  const r = await runAction(t, routes(runs, {}), { 'pushes-per-hour': '2' });
  assert.match(r.out, /push 3 to the branch in an hour/);
  assert.equal(r.calls.some((c) => c.endsWith('/jobs')), false);
});

test('merges to the default branch have no hourly limit, only the one for the repository', async (t) => {
  const runs = [2, 3, 4].map((id) => makeRun(id, id));
  const event = { repository: { private: true, default_branch: 'feature/x' } };
  const ok = await runAction(t, routes(runs, {}), { 'pushes-per-hour': '1' }, event);
  assert.equal(ok.code, 0);
  const fork = { ...event, pull_request: { number: 7, head: { sha: 'sha1', ref: 'feature/x', repo: { full_name: 'me/app' } } } };
  assert.equal((await runAction(t, routes(runs, {}), { 'pushes-per-hour': '1', 'override-label': '' }, fork)).code, 1);
  assert.match(ok.summary, /in an hour \| 4 \| none/);
  const spent = { 2: [makeJob(2, 1)] };
  assert.match((await runAction(t, routes(runs, spent), { 'usd-per-day': '0' }, event)).out, /this repository would reach/);
});

test('the action reads limits from the default branch', async (t) => {
  const config: Route = (url) => (url.pathname.endsWith('/contents/.pushfuse.yml') ? { body: 'limits: { pushes-per-hour: 0 }' } : undefined);
  const r = await runAction(t, routes([makeRun(1, 1)], {}, config));
  assert.equal(r.code, 1);
  assert.match(r.out, /the limit is 0/);
});

test('a label on the pull request lets it through', async (t) => {
  const event = { pull_request: { number: 7, head: { sha: 'sha1', ref: 'feature/x', repo: { full_name: 'me/app' } } } };
  const label: Route = (url) => (url.pathname === '/repos/me/app/issues/7/labels' ? { body: [{ name: 'pushfuse-override' }] } : undefined);
  const limits = { 'pushes-per-hour': '0' };
  const through = await runAction(t, routes([], {}, label), limits, event);
  assert.equal(through.code, 0);
  assert.match(through.out, /::warning/);
  const without: Route = (url) => (url.pathname.endsWith('/labels') ? { body: [] } : undefined);
  assert.equal((await runAction(t, routes([], {}, without), limits, event)).code, 1);
});

test('the action lets the build go on when GitHub does not answer', async (t) => {
  const r = await runAction(t, () => ({ status: 500, body: {} }));
  assert.equal(r.code, 0);
  assert.match(r.out, /::warning title=pushfuse could not check::GitHub answered 500/);
});

test('the action fails on a setting it cannot read, because a silent limit is no limit', async (t) => {
  const r = await runAction(t, routes([], {}), { 'usd-per-day': 'lots' });
  assert.equal(r.code, 1);
  assert.match(r.out, /::error title=pushfuse settings::usd-per-day should be a number/);
});

test('a fork with the same branch name is counted apart', async (t) => {
  const runs = [2, 3, 4].map((id) => makeRun(id, id, { head_repository: { full_name: 'fork/app' } }));
  assert.equal((await runAction(t, routes(runs, {}), { 'pushes-per-hour': '1' })).code, 0);
});

test('the report adds up jobs and finds what ran for nothing', () => {
  const now = Date.now();
  const history = [
    // Replaced 4.5 minutes into its 20, billed as 5, so 15 were for nothing. Exactly 5 would round up to 6 whenever the clock ticks between two timestamps.
    { run: makeRun(1, 60), jobs: [makeJob(60, 20), makeJob(60, 0, { conclusion: 'skipped' })] },
    { run: makeRun(2, 55.5), jobs: [makeJob(55, 9.2, { labels: ['macos-latest'] })] },
    // The same commit again is a re-run and not a newer push.
    { run: makeRun(3, 50, { head_sha: 'sha2' }), jobs: [makeJob(50, 3)] },
    { run: makeRun(4, 40, { head_branch: 'main', event: 'schedule', name: 'Nightly' }), jobs: [makeJob(40, 2, { labels: ['self-hosted'] })] },
  ];
  const r = buildReport(history, false, now);
  assert.equal(r.total.minutes, 20 + 10 + 3);
  assert.ok(Math.abs(r.total.usd - (23 * 0.006 + 10 * 0.062)) < 1e-9);
  assert.equal(r.outdated.minutes, 15);
  assert.deepEqual(r.branches.map((b) => [b.name, b.runs]), [['feature/x', 3], ['main', 1]]);
});

test('report prints a summary and remembers how long jobs take', async (t) => {
  const { url } = await fakeGitHub(t, routes([makeRun(1, 60), makeRun(2, 30)], { 1: [makeJob(60, 12)], 2: [makeJob(30, 8)] }));
  const { work, git } = gitRepo(t, { '.github/workflows/ci.yml': 'on: push\njobs: { test: { runs-on: ubuntu-latest, steps: [] } }\n' });
  git('remote', 'set-url', 'origin', 'https://github.com/me/app.git');
  const env = { GITHUB_API_URL: url, GITHUB_TOKEN: 't' };
  const report = await cli(['report'], work, env);
  assert.equal(report.code, 0, report.err);
  assert.match(report.out, /me\/app, last 7 days: 2 runs, 20 minutes, \$0\.12/);
  const scan = await cli(['scan', '--branch', 'main', '--json'], work);
  assert.ok(Math.abs(JSON.parse(scan.out).perPush.expected - 10 * 0.006) < 0.007, scan.out);
});

test('stop asks before it cancels', async (t) => {
  const cancel: Route = (url, method) => (method === 'POST' && url.pathname.endsWith('/cancel') ? { status: 202, body: {} } : undefined);
  const { url, calls } = await fakeGitHub(t, routes([makeRun(1, 1, { status: 'in_progress' }), makeRun(2, 1, { status: 'queued' }), makeRun(3, 9)], {}, cancel));
  const env = { GITHUB_API_URL: url, GITHUB_TOKEN: 't' };
  const dir = tempDir(t);
  assert.match((await cli(['stop', '--repo', 'me/app'], dir, env)).out, /to cancel these 2 runs/);
  assert.equal(calls.some((c) => c.startsWith('POST')), false);
  assert.match((await cli(['stop', '--repo', 'me/app', '--yes'], dir, env)).out, /cancel 2 of 2/);
  assert.equal(calls.filter((c) => c.startsWith('POST')).length, 2);
});

test('stop finds runs that the status filter misses, and is calm about ones that just finished', async (t) => {
  const runs = [makeRun(1, 1, { status: 'in_progress' }), makeRun(2, 1, { status: 'waiting' }), makeRun(3, 1)];
  const lag: Route = (url, method) => {
    if (method === 'POST') return { status: url.pathname.includes('/2/') ? 409 : 202, body: {} };
    // Run 1 is in neither filtered list, and run 3 still counts as queued although it is done.
    const status = url.searchParams.get('status');
    if (status === 'in_progress') return { body: { workflow_runs: [] } };
    return status === 'queued' ? { body: { workflow_runs: [makeRun(3, 1, { status: 'queued' })] } } : undefined;
  };
  const { url, calls } = await fakeGitHub(t, routes(runs, {}, lag));
  const r = await cli(['stop', '--repo', 'me/app', '--yes'], tempDir(t), { GITHUB_API_URL: url, GITHUB_TOKEN: 't' });
  assert.match(r.out, /cancel 2 of 2/);
  assert.equal(r.code, 0);
  assert.deepEqual(calls.filter((c) => c.startsWith('POST')).map((c) => /runs\/(\d+)/.exec(c)![1]).sort(), ['1', '2']);
});

test('the command line explains itself', async (t) => {
  const dir = tempDir(t);
  assert.match((await cli(['--help'], dir)).out, /a fuse for your CI bill/);
  assert.match((await cli(['--version'], dir)).out, /^\d+\.\d+\.\d+\n$/);
  assert.match((await cli(['scan'], dir)).out, /No workflows found/);
  assert.equal((await cli(['nope'], dir)).code, 2);
  assert.match((await cli(['arm'], dir)).err, /inside a git repository/);
  write(dir, { '.github/workflows/a.yml': 'on: push\njobs: { a: { runs-on: macos-latest, steps: [] } }\n', '.github/workflows/b.yml': 'on: [' });
  const scan = await cli(['scan', '--max-usd', '1'], dir);
  assert.equal(scan.code, 1);
  assert.match(scan.out, /SKIP +\.github\/workflows\/b\.yml/);
  assert.equal((await cli(['scan', '--max-usd', '100'], dir)).code, 0);
  assert.equal((await cli(['scan', '--pushes', 'x'], dir)).code, 2);
});
