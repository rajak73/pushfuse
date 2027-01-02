// The built action, dist/action.js at the root of the repository, against this server: the two sides of the
// decisions API as they really run, with a fake GitHub for the action's own check and for its OIDC token.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { type TokenVerifier, githubActionsTokens } from '../src/auth/oidc.ts';
import { budget } from './asking.ts';
import { installed } from './github.ts';
import { API_ROOT, testApp } from './helpers.ts';
import { type RunClaims, SHA, runToken, testKeys } from './oidc.ts';

const ACTION = join(API_ROOT, '../../dist/action.js');
const REQUEST_TOKEN = 'request-token-of-the-job';

async function listen(t: TestContext, server: Server): Promise<string> {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** GitHub as the action sees it: acme/app with no .pushfuse.yml and no runs yet, so its own check lets runs go on. */
const fakeGitHub = (t: TestContext): Promise<string> =>
  listen(
    t,
    createServer((req, res) => {
      const path = new URL(req.url!, 'http://x').pathname;
      const body = path === '/repos/acme/app/actions/runs' ? { total_count: 0, workflow_runs: [] } : { message: 'Not Found' };
      res.writeHead(path === '/repos/acme/app/actions/runs' ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    }),
  );

/** GitHub's OIDC token endpoint for the job of `run`: a token for the audience the action asks for. */
const fakeTokenEndpoint = (t: TestContext, run: () => RunClaims): Promise<string> =>
  listen(
    t,
    createServer((req, res) => {
      const audience = new URL(req.url!, 'http://x').searchParams.get('audience');
      if (req.headers.authorization !== `Bearer ${REQUEST_TOKEN}` || !audience) {
        res.writeHead(401).end();
        return;
      }
      void runToken(run(), { audience }).then((value) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ value })));
    }),
  );

interface Step {
  code: number;
  out: string;
  outputs: Record<string, string>;
  summary: string;
}

/** Run the action as one step of `run`, a push to main in acme/app, with more of the event if given. */
function step(t: TestContext, env: NodeJS.ProcessEnv, run: RunClaims, event: object = {}): Promise<Step> {
  const dir = mkdtempSync(join(tmpdir(), 'pushfuse-action-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'event.json'), JSON.stringify({ repository: { private: true, default_branch: 'main' }, ...event }));
  writeFileSync(join(dir, 'summary'), '');
  writeFileSync(join(dir, 'output'), '');
  const stepEnv = {
    PATH: process.env.PATH,
    GITHUB_REPOSITORY: 'acme/app',
    GITHUB_REF: 'refs/heads/main',
    GITHUB_REF_NAME: 'main',
    GITHUB_SHA: run.sha ?? SHA,
    GITHUB_RUN_ID: String(run.runId ?? 7001),
    GITHUB_RUN_ATTEMPT: String(run.attempt ?? 1),
    GITHUB_EVENT_PATH: join(dir, 'event.json'),
    GITHUB_STEP_SUMMARY: join(dir, 'summary'),
    GITHUB_OUTPUT: join(dir, 'output'),
    INPUT_TOKEN: 'github-token',
    ...env,
  };
  return new Promise((done) => {
    execFile(process.execPath, [ACTION], { cwd: dir, env: stepEnv }, (error, out) => {
      const lines = readFileSync(join(dir, 'output'), 'utf8').split('\n').filter(Boolean);
      done({
        code: error ? Number(error.code ?? 1) : 0,
        out,
        outputs: Object.fromEntries(lines.map((line) => line.split('=', 2) as [string, string])),
        summary: readFileSync(join(dir, 'summary'), 'utf8'),
      });
    });
  });
}

/** This server, listening, with the App installed on acme, and the environment of a job of `run()` that asks it. */
async function served(t: TestContext, run: () => RunClaims) {
  // The server checks tokens for its own origin, which is known once it listens.
  let verify: TokenVerifier = () => Promise.reject(new Error('not listening yet'));
  const { app, db } = await testApp(t, { tokens: (token) => verify(token) });
  await installed(app, db);
  const serverUrl = await app.listen({ host: '127.0.0.1', port: 0 });
  verify = githubActionsTokens({ audience: serverUrl, keys: testKeys });
  const env = {
    GITHUB_API_URL: await fakeGitHub(t),
    ACTIONS_ID_TOKEN_REQUEST_URL: `${await fakeTokenEndpoint(t, run)}/token?api-version=2.0`,
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: REQUEST_TOKEN,
    'INPUT_SERVER-URL': serverUrl,
  };
  return { db, env };
}

/** A commit Claude Code made as the person. */
const CLAUDE_COMMIT = { message: 'Fix\n\nCo-Authored-By: Claude <noreply@anthropic.com>', author: { name: 'Sam Example', email: 'sam@example.com' } };

test('the built action holds a push on the server, gets the same answer in every job, and is stopped at the limit', async (t) => {
  let run: RunClaims = { runId: 7001 };
  const { db, env } = await served(t, () => run);
  await budget(db, { limitPushes: 1 });

  const first = await step(t, env, run);
  assert.equal(first.code, 0, first.out);
  assert.deepEqual(first.outputs, { blown: 'false', partial: 'false', decision: 'allow', reason: 'within-limits', agent: 'unknown', 'agent-confidence': 'unknown' });
  assert.match(first.summary, /\| This repository today \| 1 push \| 1 push \| stops the build \|/);

  // Another job of the same run asks again and is answered the same, holding nothing more.
  const again = await step(t, env, run);
  assert.equal(again.code, 0, again.out);
  assert.equal(await db.decision.count(), 1);
  assert.equal(await db.reservation.count(), 1);

  // The next push, of a commit Claude Code made as the person, passes the limit of one push a day. The server is sent
  // what the commits show, and keeps which agent the run is for.
  run = { runId: 7002, sha: 'f'.repeat(40) };
  const next = await step(t, env, run, { commits: [CLAUDE_COMMIT], head_commit: CLAUDE_COMMIT });
  assert.equal(next.code, 1, next.out);
  assert.deepEqual(next.outputs, { blown: 'true', partial: 'false', decision: 'block', reason: 'over-limit', agent: 'claude', 'agent-confidence': 'likely' });
  const kept = await db.runAttribution.findFirstOrThrow({ where: { githubRunId: 7002n } });
  assert.deepEqual([kept.agent, kept.confidence, kept.evidence], ['claude', 'likely', [{ kind: 'co-author', value: 'noreply@anthropic.com', agent: 'claude', strength: 'likely' }]]);
  // The server counts it as the action does, so the summary says it once.
  assert.match(next.summary, /\*\*Agent:\*\* claude, likely: a commit is co-authored by noreply@anthropic\.com\./);
  assert.doesNotMatch(next.summary, /as the server counts it/);
  assert.match(next.out, /::error title=Fuse blown::The PushFuse server stopped this run\. This push would pass the daily budget of acme\/app: 1 of 1 pushes are used\./);
  assert.equal(await db.reservation.count(), 1);

  // Without server-url the same step asks the server nothing.
  const withoutServer: NodeJS.ProcessEnv = { ...env };
  delete withoutServer['INPUT_SERVER-URL'];
  const alone = await step(t, withoutServer, { runId: 7003, sha: 'e'.repeat(40) });
  assert.equal(alone.code, 0, alone.out);
  assert.equal(await db.decision.count(), 2);
});

test("the built action is stopped by the budget of the agent its commits show, and shows that budget's row", async (t) => {
  let run: RunClaims = { runId: 7101, sha: 'a'.repeat(40) };
  const { db, env } = await served(t, () => run);
  await budget(db, { scope: 'agent', agent: 'claude', repository: undefined, limitPushes: 1 });
  const pushed = (commit: object) => ({ commits: [commit], head_commit: commit });

  const first = await step(t, env, run, pushed(CLAUDE_COMMIT));
  assert.equal(first.code, 0, first.out);
  assert.match(first.summary, /\| Agent claude today \| 1 push \| 1 push \| stops the build \|/);

  run = { runId: 7102, sha: 'b'.repeat(40) };
  const stopped = await step(t, env, run, pushed(CLAUDE_COMMIT));
  assert.equal(stopped.code, 1, stopped.out);
  assert.match(
    stopped.out,
    /::error title=Fuse blown::The PushFuse server stopped this run\. This push would pass the daily budget of agent claude in acme: 1 of 1 pushes are used\. Agent: claude, likely: a commit is co-authored by noreply@anthropic\.com\./,
  );

  // A person's own push counts in no agent budget.
  run = { runId: 7103, sha: 'c'.repeat(40) };
  const own = await step(t, env, run, pushed({ ...CLAUDE_COMMIT, message: 'Fix' }));
  assert.equal(own.code, 0, own.out);
  assert.doesNotMatch(own.summary, /Agent claude/);
});
