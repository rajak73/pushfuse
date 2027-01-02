// What the action decides when GitHub cannot answer in full, when a label asks to let a pull request through,
// and when a branch's own workflow passes inputs. Every test runs the built action against a fake GitHub.
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { test } from 'node:test';
import type { IssueEvent } from '../src/github.ts';
import { type Reply, type Route, ago, dotGithub, jobCalls, makeJob, makeRun, routes, runAction } from './helpers.ts';

const PR = { pull_request: { number: 7, head: { sha: 'sha1', ref: 'feature/x', repo: { full_name: 'me/app' } } } };
/** Three pushes to feature/x in the last hour, the one being checked (sha1) among them. */
const RECENT = [makeRun(1, 1), makeRun(2, 2), makeRun(3, 3)];
const OVER_PUSHES = { 'pushes-per-hour': '1' };

const decided = (r: { outputs: Record<string, string> }) => ({ decision: r.outputs.decision, reason: r.outputs.reason });
const only = (path: string, reply: Reply): Route => (url) => (url.pathname === `/repos/me/app${path}` ? reply : undefined);
const count = (calls: string[], path: string): number => calls.filter((c) => c === `GET /repos/me/app${path}`).length;

const RESET = Math.floor(Date.now() / 1000) + 1800;
const AT_RESET = `${new Date(RESET * 1000).toISOString().slice(11, 16)} UTC`;
const EXHAUSTED: Reply = {
  status: 403,
  headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(RESET) },
  body: { message: 'API rate limit exceeded for installation ID 1.' },
};

test('a used-up rate limit stops the build until it resets, where it used to let it through', async (t) => {
  for (const status of [403, 429]) {
    const r = await runAction(t, () => ({ ...EXHAUSTED, status }));
    assert.equal(r.code, 1, r.out);
    assert.deepEqual(r.outputs, { blown: 'false', partial: 'true', decision: 'block', reason: 'rate-limited', agent: 'unknown', 'agent-confidence': 'unknown' });
    assert.match(r.out, new RegExp(`::error title=pushfuse could not check::GitHub answered ${status} .*rate limit for this token is used up until ${AT_RESET}`));
    assert.match(r.summary, new RegExp(`Re-run this job after ${AT_RESET}`));
    // A primary limit is not tried again, and nothing is asked after it.
    assert.equal(r.calls.length, 1);
  }
});

test('a branch cannot set failure-policy to open to get past a used-up rate limit', async (t) => {
  const r = await runAction(t, () => EXHAUSTED, { 'failure-policy': 'open' });
  assert.equal(r.code, 1);
  assert.deepEqual(decided(r), { decision: 'block', reason: 'rate-limited' });
  assert.match(r.out, /With failure-policy auto, the build stops/);
});

test('failure-policy open lets the build go on when the workflows are the default branch\'s', async (t) => {
  const r = await runAction(t, routes([], {}, only('/actions/runs', EXHAUSTED)), { 'failure-policy': 'open' });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(decided(r), { decision: 'warn', reason: 'rate-limited' });
  assert.match(r.out, /::warning title=pushfuse could not check::.*With failure-policy open, the build goes on/);
  assert.equal(count(r.calls, '/contents/.github'), 2);

  // A push to the default branch runs its own workflows, so that needs no requests to prove.
  const onMain = await runAction(t, routes([], {}, only('/actions/runs', EXHAUSTED)), { 'failure-policy': 'open' }, { repository: { private: true, default_branch: 'feature/x' } });
  assert.equal(onMain.code, 0);
  assert.equal(count(onMain.calls, '/contents/.github'), 0);
});

test('a short secondary rate limit is waited out once, and a long one stops the build', async (t) => {
  const secondary = (headers: Record<string, string>): Reply => ({ status: 403, headers, body: { message: 'You have exceeded a secondary rate limit.' } });
  let first = true;
  const once: Route = (url) => {
    if (url.pathname !== '/repos/me/app/actions/runs' || !first) return undefined;
    first = false;
    return { ...secondary({ 'retry-after': '0' }), status: 429 };
  };
  const waited = await runAction(t, routes(RECENT, {}, once));
  assert.equal(waited.code, 0, waited.out);
  assert.deepEqual(decided(waited), { decision: 'allow', reason: 'within-limits' });
  assert.equal(count(waited.calls, '/actions/runs'), 2);

  for (const headers of [{ 'retry-after': '120' }, {}] as Record<string, string>[]) {
    const r = await runAction(t, routes(RECENT, {}, only('/actions/runs', secondary(headers))));
    assert.equal(r.code, 1, r.out);
    assert.deepEqual(decided(r), { decision: 'block', reason: 'rate-limited' });
    assert.match(r.out, /secondary rate limit is in force until \d\d:\d\d UTC/);
    assert.equal(count(r.calls, '/actions/runs'), 1);
  }
});

test('a token that may not read the runs stops the build and says which permissions the job needs', async (t) => {
  const replies: Reply[] = [
    { status: 403, body: { message: 'Resource not accessible by integration' } },
    { status: 404, body: { message: 'Not Found' } },
    { status: 401, body: { message: 'Bad credentials' } },
  ];
  for (const reply of replies) {
    const r = await runAction(t, routes([], {}, only('/actions/runs', reply)));
    assert.equal(r.code, 1, r.out);
    assert.deepEqual(decided(r), { decision: 'block', reason: 'forbidden' });
    assert.match(r.out, /::error title=pushfuse could not check::GitHub answered \d+ for me\/app\/actions\/runs.*"actions: read"/);
  }
  const open = await runAction(t, routes([], {}, only('/actions/runs', replies[0]!)), { 'failure-policy': 'open' });
  assert.equal(open.code, 0);
  assert.deepEqual(decided(open), { decision: 'warn', reason: 'forbidden' });
});

test('GitHub failing or out of reach lets the build go on under auto and stops it under closed', async (t) => {
  const down = () => ({ status: 503, body: {} });
  const closed = await runAction(t, down, { 'failure-policy': 'closed' });
  assert.equal(closed.code, 1);
  assert.deepEqual(decided(closed), { decision: 'block', reason: 'unavailable' });
  // The first request is tried again once.
  assert.equal(closed.calls.length, 2);

  const port = await new Promise<number>((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });
  const away = { GITHUB_API_URL: `http://127.0.0.1:${port}` };
  const auto = await runAction(t, down, {}, {}, away);
  assert.equal(auto.code, 0, auto.out);
  assert.deepEqual(decided(auto), { decision: 'warn', reason: 'unavailable' });
  assert.match(auto.out, /::warning title=pushfuse could not check::Could not reach GitHub for me\/app\/contents\/\.pushfuse\.yml/);
  assert.equal((await runAction(t, down, { 'failure-policy': 'closed' }, {}, away)).code, 1);
});

test('an incomplete history is never taken as under budget: a warning under auto, a stop under closed', async (t) => {
  const jobs = { 1: [makeJob(1, 1)], 2: [makeJob(2, 1)], 3: [makeJob(3, 1)] };
  const auto = await runAction(t, routes(RECENT, jobs), { 'max-job-requests': '1' });
  assert.equal(auto.code, 0);
  assert.deepEqual(decided(auto), { decision: 'warn', reason: 'incomplete' });
  assert.match(auto.out, /::warning title=pushfuse could not check::Job request budget reached\. Counted 1 of 3 runs/);
  assert.match(auto.summary, /### Fuse not fully checked/);

  const closed = await runAction(t, routes(RECENT, jobs), { 'max-job-requests': '1', 'failure-policy': 'closed' });
  assert.equal(closed.code, 1);
  assert.deepEqual(decided(closed), { decision: 'block', reason: 'incomplete' });
  assert.equal(closed.outputs.blown, 'false');

  // Stopping to keep 200 requests for other work is incomplete too.
  const low = routes(RECENT, jobs, (url) => (url.pathname.endsWith('/actions/runs') ? { headers: { 'x-ratelimit-remaining': '150' }, body: { workflow_runs: RECENT } } : undefined));
  const reserve = await runAction(t, low, { 'failure-policy': 'closed' });
  assert.equal(reserve.code, 1);
  assert.deepEqual(decided(reserve), { decision: 'block', reason: 'incomplete' });
  assert.match(reserve.summary, /Near the GitHub API rate limit/);
});

test('max-job-requests 0 checks only pushes, as asked, and does not call that a gap', async (t) => {
  const r = await runAction(t, routes(RECENT, {}), { 'max-job-requests': '0', 'failure-policy': 'closed' });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.outputs, { blown: 'false', partial: 'true', decision: 'allow', reason: 'within-limits', agent: 'unknown', 'agent-confidence': 'unknown' });
  assert.equal(jobCalls(r.calls).length, 0);
  assert.match(r.summary, /max-job-requests is 0, so no jobs were read/);
});

test('a rate limit that runs out while jobs are read stops the build', async (t) => {
  const r = await runAction(t, routes(RECENT, {}, (url) => (url.pathname.endsWith('/jobs') ? EXHAUSTED : undefined)));
  assert.equal(r.code, 1);
  assert.deepEqual(decided(r), { decision: 'block', reason: 'rate-limited' });
  assert.equal(jobCalls(r.calls).length, 1);
});

test('a history cut at 1,000 runs is incomplete', async (t) => {
  // Runs that never started need no job reads, so only the cut can make the total short.
  const runs = Array.from({ length: 1000 }, (_, i) => makeRun(i + 1, i, { head_branch: 'other', status: 'requested', conclusion: null, run_attempt: 1 }));
  const r = await runAction(t, routes(runs, {}));
  assert.equal(r.code, 0);
  assert.deepEqual(decided(r), { decision: 'warn', reason: 'incomplete' });
  assert.equal(jobCalls(r.calls).length, 0);
  assert.equal(count(r.calls, '/actions/runs'), 10);
  assert.match(r.summary, /GitHub lists at most 1,000 runs/);
});

test('a run that moves to the next page while pages are read is counted once', async (t) => {
  const runs = Array.from({ length: 150 }, (_, i) => makeRun(150 - i, i + 1, { head_branch: 'other' }));
  const shifted: Route = (url) => {
    if (url.pathname !== '/repos/me/app/actions/runs') return undefined;
    // A new run started after page 1 was read, so the last run of page 1 is also the first of page 2.
    const page = Number(url.searchParams.get('page'));
    return { body: { workflow_runs: page === 1 ? runs.slice(0, 100) : runs.slice(99) } };
  };
  const jobs = Object.fromEntries(runs.map((r) => [r.id, [makeJob(30, 1)]]));
  const r = await runAction(t, routes(runs, jobs, shifted), { 'max-job-requests': '200' });
  assert.equal(r.code, 0, r.out);
  assert.equal(jobCalls(r.calls).length, 150);
  assert.match(r.summary, /The repository in 24 hours \| \$0\.90 \|/);
  assert.equal(r.outputs.partial, 'false');
});

test('runs that never got to start are not read, and re-runs always are', async (t) => {
  const other = { head_branch: 'other', run_attempt: 1 };
  const runs = [
    makeRun(1, 1, { ...other, conclusion: 'startup_failure' }),
    makeRun(2, 2, { ...other, conclusion: 'action_required' }),
    makeRun(3, 3, { ...other, status: 'pending', conclusion: null }),
    makeRun(4, 4, { ...other, conclusion: 'startup_failure', run_attempt: 2 }),
    makeRun(5, 5, other),
  ];
  const r = await runAction(t, routes(runs, {}));
  assert.deepEqual(jobCalls(r.calls).map((c) => c.split('/').at(-2)), ['4', '5']);
  assert.equal(r.outputs.partial, 'false');
  assert.deepEqual(decided(r), { decision: 'allow', reason: 'within-limits' });
});

// The override label.

const labeled = (login: string, minutesAgo: number, extra: Partial<IssueEvent> = {}): IssueEvent => ({
  event: 'labeled',
  created_at: ago(minutesAgo),
  actor: { login, type: 'User' },
  label: { name: 'pushfuse-override' },
  performed_via_github_app: null,
  ...extra,
});

interface Labels {
  labels?: string[];
  events?: IssueEvent[];
  permission?: string;
  /** Which read answers 500. */
  fail?: 'labels' | 'events' | 'permission';
}

function labelRoutes({ labels = ['pushfuse-override'], events = [labeled('lead', 5)], permission = 'write', fail }: Labels = {}): Route {
  return (url) => {
    const broken = { status: 500, body: {} };
    if (url.pathname === '/repos/me/app/issues/7/labels') return fail === 'labels' ? broken : { body: labels.map((name) => ({ name })) };
    if (url.pathname === '/repos/me/app/issues/7/events') return fail === 'events' ? broken : { body: events };
    if (/^\/repos\/me\/app\/collaborators\/[^/]+\/permission$/.test(url.pathname)) return fail === 'permission' ? broken : { body: { permission } };
    return undefined;
  };
}

test('the override label counts only when a person with write access added it in the last 24 hours', async (t) => {
  const cases: [string, Labels, RegExp | undefined][] = [
    ['write access', {}, undefined],
    ['admin access', { permission: 'admin' }, undefined],
    ['the last time it was added is what counts', { events: [labeled('ci', 30, { actor: { login: 'ci', type: 'Bot' } }), { ...labeled('ci', 20), event: 'unlabeled' }, labeled('lead', 5)] }, undefined],
    ['triage access', { permission: 'read' }, /@lead added the "pushfuse-override" label but has read access/],
    ['a bot', { events: [labeled('agent[bot]', 5, { actor: { login: 'agent[bot]', type: 'Bot' } })] }, /through a bot or an app/],
    ['an app acting for a person', { events: [labeled('lead', 5, { performed_via_github_app: { id: 1, slug: 'agent' } })] }, /through a bot or an app/],
    ['added 25 hours ago', { events: [labeled('lead', 25 * 60)] }, /25 hours ago, and it counts for 24 hours/],
    ['no label', { labels: ['bug'] }, /someone with write access adds the "pushfuse-override" label/],
    ['no event that says who added it', { events: [] }, /does not say who added/],
  ];
  for (const [name, setup, refused] of cases) {
    const r = await runAction(t, routes(RECENT, {}, labelRoutes(setup)), OVER_PUSHES, PR);
    if (!refused) {
      assert.equal(r.code, 0, `${name}: ${r.out}`);
      assert.deepEqual(decided(r), { decision: 'allow', reason: 'override' }, name);
      assert.match(r.out, /::warning title=pushfuse::Let through although this would be push 3/, name);
      continue;
    }
    assert.equal(r.code, 1, name);
    assert.deepEqual(r.outputs, { blown: 'true', partial: 'true', decision: 'require-approval', reason: 'over-limit', agent: 'unknown', 'agent-confidence': 'unknown' }, name);
    assert.match(r.out, refused, name);
  }
});

test('an override that cannot be checked does not count', async (t) => {
  for (const fail of ['labels', 'events', 'permission'] as const) {
    const r = await runAction(t, routes(RECENT, {}, labelRoutes({ fail })), OVER_PUSHES, PR);
    assert.equal(r.code, 1, fail);
    assert.deepEqual(decided(r), { decision: 'require-approval', reason: 'over-limit' }, fail);
    assert.match(r.out, /Could not check .*does not count: GitHub answered 500/, fail);
  }
  // Ten full pages of events, and the newest could be on the eleventh.
  const busy = Array.from({ length: 100 }, () => ({ ...labeled('lead', 5), event: 'commented' }));
  const many = await runAction(t, routes(RECENT, {}, labelRoutes({ events: busy })), OVER_PUSHES, PR);
  assert.equal(many.code, 1);
  assert.match(many.out, /too many events/);
});

test('no label lifts the limit for the whole repository', async (t) => {
  // Five minutes at $0.006 each: $0.03 a run, so the second run passes $0.05.
  const jobs = { 1: [makeJob(10, 5)], 2: [makeJob(10, 5)], 3: [makeJob(10, 5)] };
  const both = await runAction(t, routes(RECENT, jobs, labelRoutes()), { ...OVER_PUSHES, 'usd-per-day': '0.05' }, PR);
  assert.equal(both.code, 1);
  assert.deepEqual(decided(both), { decision: 'block', reason: 'over-limit' });
  assert.match(both.out, /::error title=Fuse blown::Stopped because this repository would reach \$0\.06/);

  // Over the repository's limit alone, the label is not even read.
  const repo = await runAction(t, routes(RECENT, jobs, labelRoutes()), { 'usd-per-day': '0.05' }, PR);
  assert.equal(repo.code, 1);
  assert.deepEqual(decided(repo), { decision: 'block', reason: 'over-limit' });
  assert.equal(repo.calls.some((c) => c.endsWith('/labels')), false);
});

test('a push with no pull request cannot be let through by a label', async (t) => {
  const r = await runAction(t, routes(RECENT, {}, labelRoutes()), OVER_PUSHES);
  assert.equal(r.code, 1);
  assert.deepEqual(decided(r), { decision: 'block', reason: 'over-limit' });
  assert.equal(r.calls.some((c) => c.endsWith('/labels')), false);
});

// Inputs that the branch's own workflow passes.

const CONFIG = only('/contents/.pushfuse.yml', { body: 'limits: { pushes-per-hour: 2 }' });
const both = (...list: Route[]): Route => (url, method) => list.reduce<Reply | undefined>((hit, r) => hit ?? r(url, method), undefined);

test('inputs cannot loosen .pushfuse.yml on a branch that changes .github', async (t) => {
  const changed = await runAction(t, routes(RECENT, {}, both(CONFIG, dotGithub('tree-on-branch'))), { 'pushes-per-hour': '50' }, PR);
  assert.equal(changed.code, 1, changed.out);
  assert.match(changed.out, /::notice title=pushfuse::This run does not use the default branch's workflows.*Not used: pushes-per-hour/);
  assert.match(changed.out, /push 3 to the branch in an hour, and the limit is 2/);

  const unchanged = await runAction(t, routes(RECENT, {}, CONFIG), { 'pushes-per-hour': '50' }, PR);
  assert.equal(unchanged.code, 0, unchanged.out);
  assert.match(unchanged.summary, /in an hour \| 3 \| 50 \|/);

  // When GitHub cannot say what the branch holds, the inputs may not loosen anything.
  const unknown = await runAction(t, routes(RECENT, {}, both(CONFIG, only('/contents/.github', { status: 500, body: {} }))), { 'pushes-per-hour': '50' }, PR);
  assert.equal(unknown.code, 1);
});

test('an input that only tightens the limits needs no look at the workflows', async (t) => {
  const r = await runAction(t, routes(RECENT, {}, CONFIG), { 'pushes-per-hour': '1' }, PR);
  assert.equal(r.code, 1);
  assert.match(r.out, /the limit is 1/);
  assert.equal(count(r.calls, '/contents/.github'), 0);
});

test('on a branch that changes .github, the other inputs cannot weaken the check either', async (t) => {
  const changed = dotGithub('tree-on-branch');
  const jobs = { 1: [makeJob(1, 1)], 2: [makeJob(2, 1)], 3: [makeJob(3, 1)] };
  const noJobs = await runAction(t, routes(RECENT, jobs, changed), { 'max-job-requests': '0' });
  assert.equal(jobCalls(noJobs.calls).length, 3);

  const forbidden = only('/actions/runs/1/jobs', { status: 403, body: { message: 'Resource not accessible by integration' } });
  const open = await runAction(t, routes(RECENT, jobs, both(changed, forbidden)), { 'failure-policy': 'open' });
  assert.equal(open.code, 1);
  assert.deepEqual(decided(open), { decision: 'block', reason: 'forbidden' });

  // A label that maintainers add for other reasons cannot become the override.
  const bug = await runAction(t, routes(RECENT, {}, both(changed, labelRoutes({ labels: ['bug'], events: [labeled('lead', 5, { label: { name: 'bug' } })] }))), { ...OVER_PUSHES, 'override-label': 'bug' }, PR);
  assert.equal(bug.code, 1);
  assert.match(bug.out, /adds the "pushfuse-override" label/);
});

test('a push to the default branch uses its own inputs without a check', async (t) => {
  const event = { repository: { private: true, default_branch: 'feature/x' } };
  const r = await runAction(t, routes(RECENT, {}), { 'usd-per-day': '1000' }, event);
  assert.equal(r.code, 0);
  assert.match(r.summary, /The repository in 24 hours \| \$0\.00 \| \$1,000\.00 \|/);
  assert.equal(count(r.calls, '/contents/.github'), 0);
});

// Prices and branch keys.

test('runner labels GitHub does not price are never free, not even in a public repository', async (t) => {
  const jobs = { 1: [makeJob(20, 10, { labels: ['our-big-box'] }), makeJob(20, 10)] };
  const event = { repository: { private: false } };
  const r = await runAction(t, routes([makeRun(1, 20)], jobs), { 'usd-per-day': '0.05' }, event);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /this repository would reach \$0\.06/);
  assert.match(r.summary, /The repository in 24 hours \| \$0\.06 \| \$0\.05 \|/);
  assert.match(r.summary, /Priced as a guess: our-big-box\./);
});

test('the pull request of a deleted fork is not counted as the base repository\'s branch of that name', async (t) => {
  const gone = { pull_request: { number: 7, head: { sha: 'sha1', ref: 'feature/x', repo: null } } };
  // Two pushes to me/app's own feature/x, and one from the fork before it was deleted.
  const runs = [makeRun(2, 2), makeRun(3, 3), makeRun(4, 4, { head_repository: null })];
  const held = await runAction(t, routes(runs, {}), { 'pushes-per-hour': '2', 'override-label': '' }, gone);
  assert.equal(held.code, 0, held.out);
  assert.match(held.summary, /in an hour \| 2 \|/);
  const blown = await runAction(t, routes(runs, {}), { 'pushes-per-hour': '1', 'override-label': '' }, gone);
  assert.equal(blown.code, 1);
});

test('says which agent the run is for, and what shows it, in the summary and the outputs', async (t) => {
  const agentOf = (r: { outputs: Record<string, string> }) => [r.outputs.agent, r.outputs['agent-confidence']];
  // A run of the Copilot coding agent, approved by the person who asked for it.
  const copilotPr = { pull_request: { ...PR.pull_request, user: { login: 'Copilot' }, head: { ...PR.pull_request.head, ref: 'copilot/fix' } } };
  const copilot = await runAction(t, routes(RECENT, {}), {}, copilotPr, { GITHUB_ACTOR: 'Copilot', GITHUB_TRIGGERING_ACTOR: 'sam-example' });
  assert.equal(copilot.code, 0, copilot.out);
  assert.deepEqual(agentOf(copilot), ['copilot', 'confirmed']);
  assert.match(copilot.summary, /\*\*Agent:\*\* copilot, confirmed: the run was started by Copilot\. Also seen: the pull request was opened by Copilot and the branch is copilot\/fix\.\n/);

  // A push from Claude Code on a laptop, made as the person: only a commit shows it, and not always the newest.
  const author = { name: 'Sam Example', email: 'sam@example.com' };
  const commits = [{ message: 'Fix\n\nCo-Authored-By: Claude <noreply@anthropic.com>', author }, { message: 'Tidy', author }];
  const push = await runAction(t, routes(RECENT, {}), {}, { commits, head_commit: commits[1] }, { GITHUB_ACTOR: 'sam-example', GITHUB_REF_TYPE: 'branch' });
  assert.deepEqual(agentOf(push), ['claude', 'likely']);
  assert.match(push.summary, /\*\*Agent:\*\* claude, likely: a commit is co-authored by noreply@anthropic\.com\.\n/);
  assert.doesNotMatch(push.summary, /sam/i);

  // A person's run, started again by an app.
  const rerun = await runAction(t, routes(RECENT, {}), {}, {}, { GITHUB_ACTOR: 'sam-example', GITHUB_TRIGGERING_ACTOR: 'rerun-bot[bot]' });
  assert.deepEqual(agentOf(rerun), ['rerun-bot[bot]', 'confirmed']);

  // A branch name is shown as it is, and a tag is no branch.
  const odd = await runAction(t, routes(RECENT, {}), {}, {}, { GITHUB_REF_TYPE: 'branch', GITHUB_REF_NAME: 'claude/a_b*c' });
  assert.match(odd.summary, /\*\*Agent:\*\* claude, likely: the branch is claude\/a\\_b\\\*c\.\n/);
  const tag = await runAction(t, routes(RECENT, {}), {}, {}, { GITHUB_REF_TYPE: 'tag', GITHUB_REF_NAME: 'copilot/v1' });
  assert.deepEqual(agentOf(tag), ['unknown', 'unknown']);
  assert.match(tag.summary, /\*\*Agent:\*\* unknown: nothing points to an agent\.\n/);
});
