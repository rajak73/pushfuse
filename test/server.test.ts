// What the action does with server-url: when it asks a PushFuse server, with what, and what it makes of the
// answer. Every test runs the built action against a fake GitHub, a fake OIDC token endpoint and a fake server.
import assert from 'node:assert/strict';
import { type IncomingHttpHeaders, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type TestContext, test } from 'node:test';
import type { DecisionResponse } from '@pushfuse/core/api';
import { type Reply, type Route, makeRun, routes, runAction } from './helpers.ts';

/** Three pushes to feature/x in the last hour, well under the default limits. */
const RECENT = [makeRun(1, 1), makeRun(2, 2), makeRun(3, 3)];
const RUN = { GITHUB_RUN_ID: '4242', GITHUB_RUN_ATTEMPT: '2' };

interface Seen {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: IncomingHttpHeaders;
  body: string;
}

/** A stand-in for GitHub's OIDC token endpoint, at /token, and for a PushFuse server. */
async function fakeServer(t: TestContext, answer: (seen: Seen) => Reply | undefined): Promise<{ url: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      const url = new URL(req.url!, 'http://x');
      const request = { method: req.method!, path: url.pathname, query: url.searchParams, headers: req.headers, body };
      seen.push(request);
      const hit = url.pathname === '/token' ? { body: { value: `oidc-for-${url.searchParams.get('audience')}` } } : (answer(request) ?? { status: 404, body: {} });
      res.writeHead(hit.status ?? 200, { 'content-type': 'application/json', ...hit.headers });
      res.end(typeof hit.body === 'string' ? hit.body : JSON.stringify(hit.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}

const tokenEnv = (url: string) => ({ ACTIONS_ID_TOKEN_REQUEST_URL: `${url}/token?api-version=2.0`, ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-token-secret', ...RUN });

interface Options {
  inputs?: Record<string, string>;
  event?: object;
  env?: NodeJS.ProcessEnv;
  github?: Route;
  /** Where the action should find the server, when not at the fake one. */
  serverUrl?: string;
}

/** Run the action with server-url set to a fake server that answers POST /v1/decisions with `reply`. */
async function withServer(t: TestContext, reply: (seen: Seen) => Reply | undefined, { inputs = {}, event = {}, env, github = routes(RECENT, {}), serverUrl }: Options = {}) {
  const fake = await fakeServer(t, (seen) => (seen.path.endsWith('/v1/decisions') ? reply(seen) : undefined));
  const r = await runAction(t, github, { 'server-url': serverUrl ?? fake.url, ...inputs }, event, env ?? tokenEnv(fake.url));
  return { ...r, url: fake.url, seen: fake.seen, asked: fake.seen.filter((s) => s.path.endsWith('/v1/decisions')) };
}

const always = (reply: Reply) => () => reply;

const answer = (over: Partial<DecisionResponse> = {}): DecisionResponse => ({
  id: '5f0c6a2e-0000-4000-8000-000000000001',
  verdict: 'allow',
  rule: null,
  explanation: 'Every budget holds. This run holds $0.24 in each until its jobs finish.',
  reservation: { id: '5f0c6a2e-0000-4000-8000-000000000002', usdMicros: 240_000, expiresAt: '2027-01-02T16:30:00.000Z' },
  budgets: [
    {
      id: '9a41c0de-0000-4000-8000-000000000003',
      scope: 'repository',
      period: 'day',
      onExceed: 'block',
      windowStart: '2027-01-02T00:00:00.000Z',
      usedUsdMicros: 600_000,
      limitUsdMicros: 1_000_000,
      pushes: 3,
      limitPushes: 20,
    },
    { id: '9a41c0de-0000-4000-8000-000000000004', scope: 'org', period: 'month', onExceed: 'warn', windowStart: '2027-01-01T00:00:00.000Z', usedUsdMicros: 41_500_000, limitUsdMicros: 200_000_000, pushes: 88, limitPushes: null },
  ],
  ...over,
});

const decided = (r: { outputs: Record<string, string> }) => ({ decision: r.outputs.decision, reason: r.outputs.reason });
const problem = (status: number, detail: string): Reply => ({ status, headers: { 'content-type': 'application/problem+json' }, body: { type: 'about:blank', title: 'Refused', status, detail } });
const occurrences = (text: string, part: string): number => text.split(part).length - 1;

test('without server-url the action sends nothing anywhere but GitHub', async (t) => {
  const fake = await fakeServer(t, () => ({ body: answer() }));
  const r = await runAction(t, routes(RECENT, {}), {}, {}, tokenEnv(fake.url));
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.outputs, { blown: 'false', partial: 'false', decision: 'allow', reason: 'within-limits', agent: 'unknown', 'agent-confidence': 'unknown' });
  assert.deepEqual(fake.seen, []);
  assert.doesNotMatch(r.summary + r.out, /PushFuse server|add-mask/);
});

test('a run asks once, with a token made for that server alone and one key per run attempt', async (t) => {
  const r = await withServer(t, always({ body: answer() }));
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.outputs, { blown: 'false', partial: 'false', decision: 'allow', reason: 'within-limits', agent: 'unknown', 'agent-confidence': 'unknown' });

  const [token, asked, ...more] = r.seen;
  assert.deepEqual(more, []);
  // The audience is the server's origin, and the request token goes only to GitHub's endpoint.
  assert.equal(token!.path, '/token');
  assert.equal(token!.query.get('audience'), r.url);
  assert.equal(token!.query.get('api-version'), '2.0');
  assert.equal(token!.headers.authorization, 'Bearer request-token-secret');
  assert.equal(asked!.method, 'POST');
  assert.equal(asked!.headers.authorization, `Bearer oidc-for-${r.url}`);
  assert.equal(asked!.headers['idempotency-key'], 'gha-4242-2');
  assert.equal(asked!.headers['content-type'], 'application/json');
  // The list is sent even when it is empty, as it says that this action reads agent budgets.
  assert.equal(asked!.body, '{"evidence":[]}');
  // GitHub's toolkit masks the token, and so does the action. The request token is never written.
  assert.match(r.out, new RegExp(`^::add-mask::oidc-for-${r.url}$`, 'm'));
  assert.doesNotMatch(r.out + r.summary, /request-token-secret/);

  assert.match(r.summary, /#### PushFuse server\n\nEvery budget holds\. This run holds \$0\.24 in each until its jobs finish\./);
  assert.match(r.summary, /\| This repository today \| \$0\.60, 3 pushes \| \$1\.00, 20 pushes \| stops the build \|/);
  assert.match(r.summary, /\| The account this month \| \$41\.50 \| \$200\.00 \| warns \|/);
});

test("an agent budget's row names the agent whose window it is", async (t) => {
  const base = answer().budgets[0]!;
  const window = (agent: string, n: number) => ({ ...base, id: `9a41c0de-0000-4000-8000-00000000001${n}`, scope: 'agent' as const, agent, limitPushes: null });
  const r = await withServer(t, always({ body: answer({ budgets: [window('claude', 1), window('dependabot[bot]', 2), window('unknown', 3)] }) }));
  assert.equal(r.code, 0, r.out);
  assert.match(r.summary, /\| Agent claude today \| \$0\.60 \| \$1\.00 \| stops the build \|/);
  // Markdown shows a login as it is.
  assert.match(r.summary, /\| Agent dependabot\\\[bot\\\] today \| \$0\.60 \|/);
  assert.match(r.summary, /\| Unknown agents today \| \$0\.60 \|/);
});

test('a run sends the server only the evidence the server takes from a run, and is told when the server counts it otherwise', async (t) => {
  // A push from Claude Code, made as the person, on a branch named for Claude, in an attempt started again by an app.
  const author = { name: 'Sam Example', email: 'sam@example.com' };
  const commits = [{ message: 'Fix\n\nCo-Authored-By: Claude <noreply@anthropic.com>', author: { ...author, email: 'noreply@anthropic.com' } }];
  const event = { commits, head_commit: commits[0] };
  const env = (url: string) => ({ ...tokenEnv(url), GITHUB_ACTOR: 'sam-example', GITHUB_TRIGGERING_ACTOR: 'rerun-bot[bot]', GITHUB_REF_TYPE: 'branch', GITHUB_REF_NAME: 'claude/fix' });
  const claude = {
    agent: 'claude',
    confidence: 'likely' as const,
    evidence: [
      { kind: 'branch' as const, value: 'claude/fix', agent: 'claude', strength: 'likely' as const },
      { kind: 'commit-author' as const, value: 'noreply@anthropic.com', agent: 'claude', strength: 'likely' as const },
    ],
  };
  const fake = await fakeServer(t, (seen) => (seen.path === '/v1/decisions' ? { body: answer({ attribution: claude }) } : undefined));
  const r = await runAction(t, routes(RECENT, {}), { 'server-url': fake.url }, event, env(fake.url));
  assert.equal(r.code, 0, r.out);
  assert.deepEqual([r.outputs.agent, r.outputs['agent-confidence']], ['claude', 'likely']);
  // No account, no branch and no name of a person: the server reads those from GitHub, and a person's are no evidence.
  const sent = JSON.parse(fake.seen.find((s) => s.path === '/v1/decisions')!.body);
  assert.deepEqual(sent, {
    evidence: [
      { kind: 'commit-author', value: 'noreply@anthropic.com' },
      { kind: 'co-author', value: 'noreply@anthropic.com' },
    ],
  });
  assert.doesNotMatch(JSON.stringify(sent), /sam|rerun-bot|claude\/fix/i);
  // The server did not hear of the re-run yet, so it counts the run as claude's without it.
  assert.match(
    r.summary,
    /\*\*Agent, as the server counts it:\*\* claude, likely: the branch is claude\/fix and a commit is authored by noreply@anthropic\.com\.\n/,
  );

  // When the server counts the run as the action does, the summary says it once.
  const same = await fakeServer(t, (seen) => (seen.path === '/v1/decisions' ? { body: answer({ attribution: { agent: null, confidence: 'unknown', evidence: [] } }) } : undefined));
  const plain = await runAction(t, routes(RECENT, {}), { 'server-url': same.url }, {}, tokenEnv(same.url));
  assert.equal(plain.code, 0, plain.out);
  assert.match(plain.summary, /\*\*Agent:\*\* unknown: nothing points to an agent\./);
  assert.doesNotMatch(plain.summary, /as the server counts it/);
});

test('a server behind a path is asked there, and the token is still made for its origin', async (t) => {
  const fake = await fakeServer(t, (seen) => (seen.path === '/pushfuse/v1/decisions' ? { body: answer() } : undefined));
  const r = await runAction(t, routes(RECENT, {}), { 'server-url': `${fake.url}/pushfuse/` }, {}, tokenEnv(fake.url));
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(fake.seen.map((s) => `${s.method} ${s.path}`), ['GET /token', 'POST /pushfuse/v1/decisions']);
  assert.equal(fake.seen[0]!.query.get('audience'), fake.url);
});

test('a run the server stops is stopped, and the summary says why once', async (t) => {
  const explanation = 'This run would pass the daily budget of me/app: $0.90 of $1.00 is used or held, and the run needs $0.24.';
  const r = await withServer(t, always({ body: answer({ verdict: 'block', rule: 'budget:9a41c0de-0000-4000-8000-000000000003', explanation, reservation: null }) }));
  assert.equal(r.code, 1, r.out);
  assert.deepEqual(r.outputs, { blown: 'true', partial: 'false', decision: 'block', reason: 'over-limit', agent: 'unknown', 'agent-confidence': 'unknown' });
  assert.match(r.out, /::error title=Fuse blown::The PushFuse server stopped this run\. This run would pass the daily budget of me\/app/);
  assert.match(r.summary, /^### Fuse blown$/m);
  assert.equal(occurrences(r.summary, explanation), 1);
  assert.match(r.summary, /\| This repository today \|/);
});

test('a budget that only warns lets the build go on, and says so', async (t) => {
  const explanation = 'This run passes the monthly budget of me, which only warns: $200.40 of $200.00 with this run.';
  const r = await withServer(t, always({ body: answer({ verdict: 'warn', rule: 'budget:9a41c0de-0000-4000-8000-000000000004', explanation }) }));
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.outputs, { blown: 'false', partial: 'false', decision: 'warn', reason: 'budget-warning', agent: 'unknown', 'agent-confidence': 'unknown' });
  assert.match(r.out, /::warning title=pushfuse budget::This run passes the monthly budget of me, which only warns/);
  assert.match(r.summary, /^### Over a budget that warns$/m);
});

test('a run the action stops itself asks nothing, and one it lets through with a warning still asks', async (t) => {
  const stopped = await withServer(t, always({ body: answer() }), { inputs: { 'pushes-per-hour': '1' } });
  assert.equal(stopped.code, 1);
  assert.deepEqual(decided(stopped), { decision: 'block', reason: 'over-limit' });
  assert.deepEqual(stopped.seen, []);

  // GitHub fails, so the action would go on with a warning; the server's block is the stricter answer.
  const failing: Route = (url) => (url.pathname === '/repos/me/app/actions/runs' ? { status: 502, body: { message: 'Bad Gateway' } } : undefined);
  const r = await withServer(t, always({ body: answer({ verdict: 'block', explanation: 'This push would pass the hourly budget of me/app: 20 of 20 pushes are used.' }) }), { github: routes(RECENT, {}, failing) });
  assert.equal(r.code, 1, r.out);
  assert.deepEqual(r.outputs, { blown: 'true', partial: 'true', decision: 'block', reason: 'over-limit', agent: 'unknown', 'agent-confidence': 'unknown' });
  assert.equal(r.asked.length, 1);

  // A server that lets the run through does not take the action's warning away.
  const allowed = await withServer(t, always({ body: answer() }), { github: routes(RECENT, {}, failing) });
  assert.equal(allowed.code, 0, allowed.out);
  assert.deepEqual(allowed.outputs, { blown: 'false', partial: 'true', decision: 'warn', reason: 'unavailable', agent: 'unknown', 'agent-confidence': 'unknown' });
  assert.match(allowed.summary, /#### PushFuse server\n\nEvery budget holds/);
});

test('a server that fails is asked once more with the same key, and then the failure policy decides', async (t) => {
  let calls = 0;
  const recovers = await withServer(t, () => (++calls === 1 ? { status: 503, body: 'down for a moment' } : { body: answer() }));
  assert.equal(recovers.code, 0, recovers.out);
  assert.deepEqual(decided(recovers), { decision: 'allow', reason: 'within-limits' });
  assert.deepEqual(recovers.asked.map((s) => s.headers['idempotency-key']), ['gha-4242-2', 'gha-4242-2']);

  const down = await withServer(t, always(problem(500, 'The server failed.')));
  assert.equal(down.code, 0, down.out);
  assert.deepEqual(down.outputs, { blown: 'false', partial: 'true', decision: 'warn', reason: 'unavailable', agent: 'unknown', 'agent-confidence': 'unknown' });
  assert.equal(down.asked.length, 2);
  assert.match(down.out, /::warning title=pushfuse could not check::The PushFuse server answered 500: The server failed\. With failure-policy auto, the build goes on/);

  const closed = await withServer(t, always(problem(500, 'The server failed.')), { inputs: { 'failure-policy': 'closed' } });
  assert.equal(closed.code, 1);
  assert.deepEqual(decided(closed), { decision: 'block', reason: 'unavailable' });
});

test('a server that cannot be reached is tried twice, and counts as an outage', async (t) => {
  const gone = createServer();
  await new Promise<void>((r) => gone.listen(0, '127.0.0.1', r));
  const { port } = gone.address() as AddressInfo;
  await new Promise<void>((r) => gone.close(() => r()));

  const r = await withServer(t, always({ body: answer() }), { serverUrl: `http://127.0.0.1:${port}` });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.outputs, { blown: 'false', partial: 'true', decision: 'warn', reason: 'unavailable', agent: 'unknown', 'agent-confidence': 'unknown' });
  assert.match(r.out, /The PushFuse server did not answer: ECONNREFUSED/);
  // The token was made for the server that was named, not for the one that answered it.
  assert.equal(r.seen[0]!.query.get('audience'), `http://127.0.0.1:${port}`);
});

test('a server that refuses the run, or is out of capacity, stops the build under auto and says what it said', async (t) => {
  for (const status of [401, 403]) {
    const r = await withServer(t, always(problem(status, 'The PushFuse App is not installed on me/app, or GitHub has not told this server yet.')));
    assert.equal(r.code, 1, r.out);
    assert.deepEqual(decided(r), { decision: 'block', reason: 'forbidden' });
    assert.match(r.out, new RegExp(`The PushFuse server refused this run with ${status}: The PushFuse App is not installed on me/app`));
    assert.equal(r.asked.length, 1, 'a refusal is not asked again');
  }

  const busy = await withServer(t, always({ ...problem(429, 'Too many requests.'), headers: { 'retry-after': '600' } }));
  assert.equal(busy.code, 1);
  assert.deepEqual(decided(busy), { decision: 'block', reason: 'rate-limited' });
  assert.match(busy.summary, /Re-run this job after \d\d:\d\d UTC/);

  const open = await withServer(t, always(problem(403, 'The PushFuse App is suspended on me.')), { inputs: { 'failure-policy': 'open' } });
  assert.equal(open.code, 0);
  assert.deepEqual(decided(open), { decision: 'warn', reason: 'forbidden' });
});

test('an answer that does not fit the contract is an outage, not a decision', async (t) => {
  for (const body of [{ ...answer(), verdict: 'maybe' }, '<html>gateway</html>', { ...answer(), budgets: 'none' }]) {
    const r = await withServer(t, always({ body }));
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(decided(r), { decision: 'warn', reason: 'unavailable' });
    assert.match(r.out, /The PushFuse server's answer does not fit version 1 of the decisions API/);
  }
});

test('without id-token: write the job is told what it needs, and runs GitHub gives no token to go on with a warning', async (t) => {
  const push = await withServer(t, always({ body: answer() }), { env: RUN });
  assert.equal(push.code, 1, push.out);
  assert.deepEqual(decided(push), { decision: 'block', reason: 'forbidden' });
  assert.match(push.out, /The job needs the permission "id-token: write" to ask the PushFuse server/);
  assert.deepEqual(push.seen, []);

  const fork = { pull_request: { number: 7, head: { sha: 'sha1', ref: 'feature/x', repo: { full_name: 'someone/app' } } } };
  const fromFork = await withServer(t, always({ body: answer() }), { env: RUN, event: fork });
  assert.equal(fromFork.code, 0, fromFork.out);
  assert.deepEqual(decided(fromFork), { decision: 'warn', reason: 'unavailable' });
  assert.match(fromFork.out, /GitHub gives this run no OIDC token/);

  const dependabot = await withServer(t, always({ body: answer() }), { env: { ...RUN, GITHUB_ACTOR: 'dependabot[bot]' } });
  assert.equal(dependabot.code, 0, dependabot.out);
  assert.deepEqual(decided(dependabot), { decision: 'warn', reason: 'unavailable' });

  // pull_request_target runs in the base repository, where the job can ask for a token.
  const target = await withServer(t, always({ body: answer() }), { env: { ...RUN, GITHUB_EVENT_NAME: 'pull_request_target' }, event: fork });
  assert.equal(target.code, 1, target.out);
  assert.deepEqual(decided(target), { decision: 'block', reason: 'forbidden' });
});

test('a token endpoint that cannot be used is an outage, and the step still reports', async (t) => {
  for (const url of ['not a url', 'http://127.0.0.1:1/token']) {
    const r = await withServer(t, always({ body: answer() }), { env: { ...RUN, ACTIONS_ID_TOKEN_REQUEST_URL: url, ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-token-secret' } });
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(r.outputs, { blown: 'false', partial: 'true', decision: 'warn', reason: 'unavailable', agent: 'unknown', 'agent-confidence': 'unknown' });
    assert.deepEqual(r.asked, []);
  }
});

test("server-url has to be https, because the run's token is sent to it", async (t) => {
  for (const [url, says] of [
    ['http://pushfuse.example.com', /server-url should start with https:\/\//],
    ['pushfuse.example.com', /server-url should be an address such as https:\/\/pushfuse\.example\.com/],
  ] as const) {
    const r = await withServer(t, always({ body: answer() }), { serverUrl: url });
    assert.equal(r.code, 1);
    assert.deepEqual(decided(r), { decision: 'block', reason: 'settings' });
    assert.match(r.out, says);
    assert.deepEqual(r.calls, [], 'nothing is asked, of GitHub either');
    assert.deepEqual(r.seen, []);
  }
});

test('what the server says cannot write workflow commands into the log', async (t) => {
  const r = await withServer(t, always({ body: answer({ verdict: 'warn', explanation: 'Over.\n::error::forged\r\n::set-output name=decision::allow' }) }));
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(decided(r), { decision: 'warn', reason: 'budget-warning' });
  assert.doesNotMatch(r.out, /^::(error|set-output)/m);
  assert.match(r.out, /Over\.%0A::error::forged%0D%0A::set-output/);
});
