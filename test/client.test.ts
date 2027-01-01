// The GitHub client on its own: how it reads failures, when it tries again, and how it lists runs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GitHub, GitHubError } from '../src/github.ts';
import { type Reply, fakeGitHub, makeRun } from './helpers.ts';

async function failure(t: Parameters<typeof fakeGitHub>[0], reply: Reply): Promise<{ error: GitHubError; calls: number }> {
  const { url, calls } = await fakeGitHub(t, () => reply);
  const error = await new GitHub('me/app', 't', url).labels(1).then(() => assert.fail('no error'), (e: unknown) => e);
  assert.ok(error instanceof GitHubError);
  return { error, calls: calls.length };
}

test('GitHub\'s answers are sorted into rate limits, missing permissions and failures', async (t) => {
  const reset = Math.floor(Date.now() / 1000) + 600;
  const cases: [Reply, GitHubError['kind'], number][] = [
    [{ status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) }, body: { message: 'API rate limit exceeded' } }, 'rate-limited', 1],
    [{ status: 429, headers: { 'x-ratelimit-remaining': '0' }, body: {} }, 'rate-limited', 1],
    [{ status: 403, body: { message: 'You have exceeded a secondary rate limit.' } }, 'rate-limited', 1],
    [{ status: 403, headers: { 'retry-after': '0' }, body: { message: '' } }, 'rate-limited', 2],
    [{ status: 403, body: { message: 'Resource not accessible by integration' } }, 'forbidden', 1],
    [{ status: 401, body: { message: 'Bad credentials' } }, 'forbidden', 1],
    [{ status: 404, body: { message: 'Not Found' } }, 'not-found', 1],
    [{ status: 422, body: {} }, 'unavailable', 1],
    [{ status: 502, body: {} }, 'unavailable', 2],
  ];
  for (const [reply, kind, tries] of cases) {
    const { error, calls } = await failure(t, reply);
    assert.equal(error.kind, kind, JSON.stringify(reply));
    assert.equal(calls, tries, JSON.stringify(reply));
  }
  const { error } = await failure(t, cases[0]![0]);
  assert.equal(error.retryAt, reset * 1000);
  assert.doesNotMatch(error.message, /check that the token/i);
});

test('a missing permission names what GitHub said', async (t) => {
  const { error } = await failure(t, { status: 403, body: { message: 'Resource not accessible by integration' } });
  assert.equal(error.message, 'GitHub answered 403 for me/app/issues/1/labels: Resource not accessible by integration. Check that the token can read this repository.');
});

test('the run list drops a run it is given twice and says when GitHub cut it short', async (t) => {
  const runs = Array.from({ length: 1000 }, (_, i) => makeRun(1000 - i, i));
  const { url } = await fakeGitHub(t, (u) => {
    const page = Number(u.searchParams.get('page'));
    // Each page repeats the last run of the one before, as GitHub's pages do while new runs start.
    return { body: { workflow_runs: runs.slice(Math.max(0, (page - 1) * 100 - 1), page * 100) } };
  });
  const list = await new GitHub('me/app', 't', url).runsSince(new Date(0));
  assert.equal(list.runs.length, 1000);
  assert.equal(new Set(list.runs.map((r) => r.id)).size, 1000);
  assert.deepEqual(list.runs.map((r) => r.id).slice(0, 3), [1000, 999, 998]);
  assert.equal(list.truncated, true);

  const { url: few } = await fakeGitHub(t, () => ({ body: { workflow_runs: runs.slice(0, 5) } }));
  assert.deepEqual(await new GitHub('me/app', 't', few).runsSince(new Date(0)).then((l) => [l.runs.length, l.truncated]), [5, false]);
});

test('the rate limit left is never raised by a missing header, and its reset is remembered', async (t) => {
  let n = 0;
  const first: Record<string, string> = { 'x-ratelimit-remaining': '300', 'x-ratelimit-reset': '1800000000' };
  const { url } = await fakeGitHub(t, () => ({ headers: n++ === 0 ? first : {}, body: [] }));
  const gh = new GitHub('me/app', 't', url);
  await gh.labels(1);
  await gh.labels(1);
  assert.equal(gh.rateLimitRemaining, 299);
  assert.equal(gh.rateLimitReset, 1_800_000_000_000);
});

test('the repository names the account that pays for it', async (t) => {
  const answers = [{ private: false, owner: { login: 'Acme', type: 'Organization' } }, { private: true, owner: { login: 'me', type: 'User' } }, { private: true }];
  const { url } = await fakeGitHub(t, () => ({ body: answers.shift() }));
  const gh = new GitHub('me/app', 't', url);
  assert.deepEqual(await gh.repository(), { publicRepo: true, owner: { login: 'Acme', organization: true } });
  assert.deepEqual(await gh.repository(), { publicRepo: false, owner: { login: 'me', organization: false } });
  assert.deepEqual(await gh.repository(), { publicRepo: false, owner: { login: 'me', organization: false } });
});

test('a refused billing report keeps the scopes GitHub accepts, and does not blame the repository', async (t) => {
  const asked: string[] = [];
  const { url } = await fakeGitHub(t, (u) => {
    asked.push(`${u.pathname}${u.search}`);
    return { status: 404, headers: { 'x-accepted-oauth-scopes': 'user' }, body: { message: 'Not Found' } };
  });
  const gh = new GitHub('me/app', 't', url);
  const error = await gh.billingUsage({ login: 'me', organization: false }, 2026, 12).then(() => assert.fail('no error'), (e: unknown) => e);
  assert.ok(error instanceof GitHubError);
  assert.equal(error.kind, 'not-found');
  assert.equal(error.scopes, 'user');
  assert.equal(error.message, 'GitHub answered 404 for users/me/settings/billing/usage.');
  await gh.billingUsage({ login: 'acme', organization: true }, 2027, 1).catch(() => undefined);
  assert.deepEqual(asked, ['/users/me/settings/billing/usage?year=2026&month=12', '/organizations/acme/settings/billing/usage?year=2027&month=1']);
});
