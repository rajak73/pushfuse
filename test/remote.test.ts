import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { RemoteError, fetchRepo, readSlug } from '../src/remote.ts';
import { jobsForPush } from '../src/workflow.ts';
import { cli, fakeGitHub, tempDir } from './helpers.ts';

const listed = (path: string, state = 'active', slug = 'new-owner/app', branch = 'trunk') => ({ path, state, html_url: `https://github.com/${slug}/blob/${branch}/${path}` });

/** Answer from a list of addresses, and keep the ones that were asked for. */
function web(t: TestContext, pages: Record<string, unknown>): string[] {
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    asked.push(url);
    assert.equal(new Headers(init.headers).has('authorization'), false);
    const body = pages[url];
    return body === undefined ? new Response('', { status: 404 }) : new Response(typeof body === 'string' ? body : JSON.stringify(body));
  });
  return asked;
}

test('reads a repository name from what people paste', () => {
  for (const text of ['me/app', ' me/app ', 'https://github.com/me/app', 'github.com/me/app/pull/12?w=1#top', 'https://www.github.com/me/app.git', 'git@github.com:me/app.git']) {
    assert.equal(readSlug(text), 'me/app', text);
  }
  for (const text of ['', 'app', 'me/', 'https://example.com/me/app', 'me/app name', '../..x y']) assert.equal(readSlug(text), undefined, text);
});

test('reads a public repository with one lookup, and the workflows it calls', async (t) => {
  const raw = 'https://raw.githubusercontent.com';
  const ci = '.github/workflows/ci.yml';
  const asked = web(t, {
    'https://api.github.com/repos/me/app/actions/workflows?per_page=100&page=1': {
      total_count: 4,
      workflows: [listed(ci), listed('.github/workflows/off.yml', 'disabled_manually'), listed('.github/workflows/gone.yml'), { path: 'dynamic/pages/pages-build-deployment', state: 'active', html_url: 'https://github.com/x' }],
    },
    [`${raw}/new-owner/app/HEAD/${ci}`]: 'on: pull_request\njobs:\n  call:\n    uses: org/shared/.github/workflows/all.yml@feature/v2\n  other:\n    uses: org/private/.github/workflows/x.yml@v1\n',
    [`${raw}/org/shared/feature/v2/.github/workflows/all.yml`]: 'on: workflow_call\njobs:\n  a: { runs-on: ubuntu-latest }\n  b: { uses: ./.github/workflows/b.yml }\n',
    [`${raw}/org/shared/feature/v2/.github/workflows/b.yml`]: 'on: workflow_call\njobs:\n  c: { runs-on: ubuntu-latest }\n',
  });
  const found = await fetchRepo('me/app');
  assert.equal(found.slug, 'new-owner/app');
  assert.equal(found.defaultBranch, 'trunk');
  assert.equal(found.publicRepo, true);
  assert.deepEqual(found.disabled, ['.github/workflows/off.yml']);
  assert.deepEqual(found.repo.workflows.map((w) => w.path), [ci]);
  assert.equal(asked.filter((u) => u.startsWith('https://api.')).length, 1);

  const jobs = jobsForPush(found.repo, { branch: 'x', defaultBranch: 'trunk', pullRequest: true });
  assert.deepEqual(jobs.map((j) => `${j.fullName}${j.external ? ' (guess)' : ''}`), ['call / a', 'call / b / c', 'other (guess)']);
});

test('explains a missing repository, a used-up limit and a lost connection', async (t) => {
  const answers = [
    async () => new Response('', { status: 404 }),
    async () => new Response('', { status: 403, headers: { 'x-ratelimit-limit': '60', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Date.now() / 1000 + 600) } }),
    async () => new Response('', { status: 502 }),
    async () => Promise.reject(new TypeError('fetch failed')),
  ];
  t.mock.method(globalThis, 'fetch', () => answers.shift()!());
  for (const expected of [/does not show us a repository called me\/app/, /allows 60 lookups an hour.* Try again in 10 minutes/, /answered with an error \(502\)/, /could not reach GitHub/]) {
    await assert.rejects(fetchRepo('me/app'), (e: Error) => e instanceof RemoteError && expected.test(e.message));
  }
});

test('scan looks at a repository on GitHub, private ones too when there is a token', async (t) => {
  const { url } = await fakeGitHub(t, ({ pathname }) => {
    if (pathname === '/repos/me/app') return { body: { private: true } };
    if (pathname === '/repos/me/app/actions/workflows') return { body: { total_count: 1, workflows: [listed('.github/workflows/ci.yml', 'active', 'me/app', 'main')] } };
    if (pathname === '/repos/me/app/contents/.github/workflows/ci.yml') return { body: 'on: pull_request\njobs:\n  a: { runs-on: ubuntu-latest }\n' };
    return undefined;
  });
  const env = { GITHUB_API_URL: url, GITHUB_TOKEN: 'x' };
  const cwd = tempDir(t);
  const [found, json, missing, nonsense] = await Promise.all([
    cli(['scan', 'https://github.com/me/app'], cwd, env),
    cli(['scan', 'me/app', '--json'], cwd, env),
    cli(['scan', 'me/other'], cwd, env),
    cli(['scan', 'nonsense'], cwd, env),
  ]);
  assert.equal(found.code, 0, found.err);
  assert.match(found.out, /me\/app: one push to a branch with an open pull request starts 1 job\./);
  assert.match(found.out, /\$2\.16/);
  assert.doesNotMatch(found.out, /This repository is public/);
  assert.equal(JSON.parse(json.out).repository, 'me/app');
  assert.equal(missing.code, 2);
  assert.match(missing.err, /does not show us a repository called me\/other/);
  assert.equal(nonsense.code, 2);
  assert.match(nonsense.err, /Write it as owner\/name/);
});
