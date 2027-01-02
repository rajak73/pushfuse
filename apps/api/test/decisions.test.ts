import assert from 'node:assert/strict';
import { test } from 'node:test';
import { releasePath } from '@pushfuse/core/api';
import { generateKeyPair } from 'jose';
import { githubActionsTokens } from '../src/auth/oidc.ts';
import { HOLD_MS } from '../src/budgets/decide.ts';
import { expireReservations } from '../src/budgets/settle.ts';
import { drain, workOnce } from '../src/webhooks/worker.ts';
import { NOW, ask, budget, decision, setup } from './asking.ts';
import { SITE, deliver, installationEvent, installationRepositoriesEvent, workflowJobEvent, workflowRunEvent } from './github.ts';
import { testApp } from './helpers.ts';
import { AUDIENCE, type RunClaims, runToken } from './oidc.ts';

test('a request without a valid OIDC token is refused before anything else is read', async (t) => {
  const { app, db } = await setup(t);
  const other = await generateKeyPair('RS256');
  const refused: [string | undefined, RegExp][] = [
    [undefined, /Authorization: Bearer <token>.*id-token: write/],
    ['not-a-token', /is not valid/],
    [await runToken({}, { key: other.privateKey }), /is not valid/],
    [await runToken({}, { audience: 'https://elsewhere.example' }), new RegExp(`audience ${AUDIENCE}`)],
    [await runToken({}, { issuer: 'https://token.actions.example' }), /not issued by GitHub Actions/],
    [await runToken({}, { expiresIn: -120 }), /has expired/],
    [await runToken({}, { claims: { repository_id: 'x' } }), /repository_id claim is not a GitHub id/],
  ];
  for (const [token, detail] of refused) {
    const res = await app.inject({ method: 'POST', url: '/v1/decisions', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}) }, payload: 'not json at all' });
    assert.equal(res.statusCode, 401, res.body);
    assert.match(res.headers['www-authenticate'] as string, /^Bearer/);
    assert.match(res.json().detail, detail);
  }
  assert.equal(await db.decision.count(), 0);
});

test("a server that cannot fetch GitHub's keys answers 503, so that the action's failure policy decides", async (t) => {
  const s = await testApp(t, {
    tokens: githubActionsTokens({
      audience: AUDIENCE,
      keys: async () => {
        throw new TypeError('fetch failed');
      },
    }),
  });
  const res = await ask(s.app);
  assert.equal(res.statusCode, 503);
  assert.equal(res.headers['retry-after'], '30');
  assert.equal(res.json().detail, "GitHub's OIDC signing keys could not be fetched.");
});

test('only repositories the App is installed on, and active, get decisions', async (t) => {
  const { app, db } = await setup(t);
  const forbidden = async (run: RunClaims, detail: string) => {
    const res = await ask(app, run);
    assert.equal(res.statusCode, 403, res.body);
    assert.equal(res.json().detail, detail);
  };
  await forbidden({ repository: 'acme/unknown', repositoryId: 9999 }, 'The PushFuse App is not installed on acme/unknown, or GitHub has not told this server yet.');
  // The repository moved to another account, whose token now names it.
  await forbidden({ repository: 'gamma/app', owner: 'gamma', ownerId: 503 }, 'The PushFuse App is not installed on gamma/app, or GitHub has not told this server yet.');

  const receive = async (event: string, payload: object) => {
    assert.equal((await deliver(app, event, payload)).statusCode, 202);
    await drain(db);
  };
  await receive('installation_repositories', installationRepositoriesEvent('removed', [], [SITE]));
  await forbidden({ repository: 'acme/site', repositoryId: SITE.id }, 'The PushFuse App is not installed on acme/site, or GitHub has not told this server yet.');
  await receive('installation', installationEvent('suspend', [], { suspended_at: '2027-01-02T09:00:00Z' }));
  await forbidden({}, 'The PushFuse App is suspended on acme.');
  await receive('installation', installationEvent('deleted'));
  await forbidden({}, 'The PushFuse App is not installed on acme/app, or GitHub has not told this server yet.');
  assert.equal(await db.decision.count(), 0);
});

test('a request has to carry an Idempotency-Key and a body of version 1', async (t) => {
  const { app } = await setup(t);
  const missing = await app.inject({ method: 'POST', url: '/v1/decisions', headers: { authorization: `Bearer ${await runToken()}` }, payload: {} });
  assert.equal(missing.statusCode, 400);
  assert.match(missing.json().detail, /Idempotency-Key/);
  for (const estimate of [-1, 1.5, 'ten']) {
    const res = await ask(app, {}, { estimate: estimate as number });
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().detail, 'The body does not fit version 1 of the decisions API: estimateUsdMicros should be a whole number, 0 or more.');
  }
});

test('a run that no budget covers is allowed, holds nothing, and the answer is kept', async (t) => {
  const { app, db } = await setup(t);
  const answer = await decision(app, {}, { estimate: 50_000 });
  assert.deepEqual(
    { ...answer, id: '' },
    { id: '', verdict: 'allow', rule: null, explanation: 'No budget applies to acme/app.', reservation: null, budgets: [], attribution: { agent: null, confidence: 'unknown', evidence: [] } },
  );
  const stored = await db.decision.findUniqueOrThrow({ where: { id: answer.id } });
  assert.equal(stored.verdict, 'allow');
  assert.deepEqual(stored.response, answer);
  assert.deepEqual(stored.subject, {
    repository: 'acme/app',
    ref: 'refs/heads/main',
    branch: 'main',
    sha: '0123456789abcdef0123456789abcdef01234567',
    event: 'push',
    actor: 'octocat',
    workflow: '.github/workflows/ci.yml',
    runId: '7001',
    runAttempt: 1,
    push: '9001:main:0123456789abcdef0123456789abcdef01234567',
  });
  assert.equal(await db.reservation.count(), 0);
});

test('the server says which agent a run is for and what shows it, from GitHub and from what a run may send, and keeps it', async (t) => {
  const { app, db } = await setup(t);
  const kept = async (runId: number, attempt = 1) => {
    const row = await db.runAttribution.findUniqueOrThrow({
      where: { repositoryId_githubRunId_runAttempt: { repositoryId: (await db.repository.findFirstOrThrow({ where: { fullName: 'acme/app' } })).id, githubRunId: BigInt(runId), runAttempt: attempt } },
    });
    return { agent: row.agent, confidence: row.confidence, evidence: row.evidence };
  };

  // A run of the Copilot coding agent: its token names the account that started it.
  const copilot = await decision(app, { runId: 7101, actor: 'Copilot', branch: 'copilot/fix' });
  assert.deepEqual(copilot.attribution, {
    agent: 'copilot',
    confidence: 'confirmed',
    evidence: [
      { kind: 'actor', value: 'Copilot', agent: 'copilot', strength: 'confirmed' },
      { kind: 'triggering-actor', value: 'Copilot', agent: 'copilot', strength: 'confirmed' },
      { kind: 'branch', value: 'copilot/fix', agent: 'copilot', strength: 'likely' },
    ],
  });
  assert.deepEqual(await kept(7101), copilot.attribution);

  // A person's push from Claude Code: only what the run sends shows it. An account it sends is not taken, and a
  // person's address is no evidence.
  const sent = [
    { kind: 'actor' as const, value: 'claude[bot]' },
    { kind: 'co-author' as const, value: 'noreply@anthropic.com' },
    { kind: 'commit-author' as const, value: 'sam@example.com' },
  ];
  const claude = await decision(app, { runId: 7102, actor: 'sam-example' }, { evidence: sent });
  const coAuthor = { kind: 'co-author', value: 'noreply@anthropic.com', agent: 'claude', strength: 'likely' };
  assert.deepEqual(claude.attribution, { agent: 'claude', confidence: 'likely', evidence: [coAuthor] });
  // A run attempt is counted for one agent: asking again with other evidence changes nothing.
  assert.deepEqual((await decision(app, { runId: 7102, actor: 'sam-example' }, { evidence: [] })).attribution, claude.attribution);
  assert.deepEqual(await kept(7102), claude.attribution);
  assert.equal(await db.runAttribution.count(), 2);

  // On a later attempt, the account that started it comes from the workflow_run webhook, once that is in. Until then
  // the server does not say who started the attempt, as the token names only who started the run.
  assert.deepEqual((await decision(app, { runId: 7103, attempt: 2, actor: 'sam-example' })).attribution, { agent: null, confidence: 'unknown', evidence: [] });
  assert.deepEqual((await decision(app, { runId: 7106, attempt: 2, actor: 'Copilot' })).attribution, {
    agent: 'copilot',
    confidence: 'confirmed',
    evidence: [{ kind: 'actor', value: 'Copilot', agent: 'copilot', strength: 'confirmed' }],
  });
  const receive = async (payload: object) => {
    assert.equal((await deliver(app, 'workflow_run', payload)).statusCode, 202);
    await drain(db);
  };
  await receive(workflowRunEvent({ id: 7104, attempt: 2, status: 'in_progress', conclusion: null, actor: 'sam-example', triggeringActor: 'Copilot' }));
  assert.deepEqual((await decision(app, { runId: 7104, attempt: 2, actor: 'sam-example' })).attribution, {
    agent: 'copilot',
    confidence: 'confirmed',
    evidence: [{ kind: 'triggering-actor', value: 'Copilot', agent: 'copilot', strength: 'confirmed' }],
  });
  // A run of another repository tells nothing of this one's.
  await receive(workflowRunEvent({ id: 7105, attempt: 2, status: 'in_progress', conclusion: null, triggeringActor: 'Copilot', repo: SITE }));
  assert.deepEqual((await decision(app, { runId: 7105, attempt: 2 })).attribution, { agent: null, confidence: 'unknown', evidence: [] });
});

test('a run that fits its budgets is allowed and holds its estimate in each', async (t) => {
  const { app, db } = await setup(t);
  const daily = await budget(db, { limitUsd: 1 });
  const org = await budget(db, { scope: 'org', repository: undefined, period: 'month', limitUsd: 100, limitPushes: 1000 });
  const answer = await decision(app, {}, { estimate: 240_000 });

  assert.equal(answer.verdict, 'allow');
  assert.equal(answer.rule, null);
  assert.equal(answer.explanation, 'Every budget holds. This run holds $0.24 in each until its jobs finish.');
  assert.deepEqual(answer.reservation && { ...answer.reservation, id: '' }, { id: '', usdMicros: 240_000, expiresAt: new Date(NOW.getTime() + HOLD_MS).toISOString() });
  const uses = Object.fromEntries(answer.budgets.map((b) => [b.id, b]));
  assert.deepEqual(uses[daily.id], { id: daily.id, scope: 'repository', period: 'day', onExceed: 'block', windowStart: '2027-01-02T00:00:00.000Z', usedUsdMicros: 240_000, limitUsdMicros: 1_000_000, pushes: 1, limitPushes: null });
  assert.deepEqual(uses[org.id], { id: org.id, scope: 'org', period: 'month', onExceed: 'block', windowStart: '2027-01-01T00:00:00.000Z', usedUsdMicros: 240_000, limitUsdMicros: 100_000_000, pushes: 1, limitPushes: 1000 });

  const held = await db.reservation.findUniqueOrThrow({ where: { id: answer.reservation!.id }, include: { windows: true } });
  assert.equal(held.status, 'held');
  assert.equal(held.windows.length, 2);
  assert.ok(held.windows.every((w) => w.usdMicros === 240_000n && w.countsPush));
});

test('a run attempt gets one answer and holds once, however often and however it asks', async (t) => {
  const { app, db } = await setup(t);
  await budget(db, { limitUsd: 1 });
  const first = await ask(app, {}, { estimate: 100_000 });
  assert.equal(first.statusCode, 200);
  assert.equal(first.headers['idempotent-replayed'], undefined);

  const again = await ask(app, {}, { estimate: 100_000 });
  assert.equal(again.headers['idempotent-replayed'], 'true');
  assert.deepEqual(again.json(), first.json());
  // Another job of the same run, with its own estimate and key, gets the run's answer too.
  assert.deepEqual((await ask(app, {}, { estimate: 900_000, key: 'job-2' })).json(), first.json());
  const burst = await Promise.all(Array.from({ length: 10 }, () => ask(app, { runId: 7002 }, { estimate: 100_000 })));
  assert.equal(new Set(burst.map((res) => res.json().id)).size, 1);

  // A key of another form is the caller's to choose, and one that another run used is refused.
  assert.equal((await ask(app, { runId: 7003 }, { key: 'deploy', estimate: 100_000 })).statusCode, 200);
  const reused = await ask(app, { runId: 7004 }, { key: 'deploy' });
  assert.equal(reused.statusCode, 422);
  assert.match(reused.json().detail, /used by another run/);
  // A key in the action's form names its run attempt, so no run can take the key of one that has yet to ask.
  for (const key of ['gha-7005-1', 'gha-7004-2']) {
    const taken = await ask(app, { runId: 7004 }, { key });
    assert.equal(taken.statusCode, 422);
    assert.equal(taken.json().detail, `This Idempotency-Key names run ${key.split('-')[1]}, attempt ${key.split('-')[2]}, and this run is 7004, attempt 1.`);
  }
  assert.equal((await ask(app, { runId: 7005 }, { estimate: 100_000 })).statusCode, 200);

  assert.equal(await db.reservation.count(), 4);
  const window = await db.budgetWindow.findFirstOrThrow();
  assert.equal(window.usedUsdMicros, 400_000n);
  assert.equal(window.pushes, 1, 'the runs are for the same push');
});

test('a run that would pass a blocking budget is stopped, and holds nothing', async (t) => {
  const { app, db } = await setup(t);
  const daily = await budget(db, { limitUsd: 1 });
  assert.equal((await decision(app, { sha: 'a'.repeat(40) }, { estimate: 600_000 })).verdict, 'allow');

  const stopped = await decision(app, { runId: 7002, sha: 'b'.repeat(40) }, { estimate: 600_000 });
  assert.equal(stopped.verdict, 'block');
  assert.equal(stopped.rule, `budget:${daily.id}`);
  assert.equal(stopped.explanation, 'This run would pass the daily budget of acme/app: $0.60 of $1.00 is used or held, and the run needs $0.60.');
  assert.equal(stopped.reservation, null);
  assert.equal(stopped.budgets[0]?.usedUsdMicros, 600_000);
  assert.equal(stopped.budgets[0]?.pushes, 1);

  const window = await db.budgetWindow.findFirstOrThrow();
  assert.equal(window.usedUsdMicros, 600_000n);
  assert.equal(window.pushes, 1);
  assert.equal(await db.windowPush.count(), 1);
  // What is left still fits a smaller run.
  assert.equal((await decision(app, { runId: 7003, sha: 'c'.repeat(40) }, { estimate: 400_000 })).verdict, 'allow');
});

test('pushes count once for every workflow and re-run they start', async (t) => {
  const { app, db } = await setup(t);
  const hourly = await budget(db, { period: 'hour', limitPushes: 2 });
  const verdict = async (run: RunClaims) => (await decision(app, run)).verdict;

  assert.equal(await verdict({ runId: 1001, sha: 'a'.repeat(40) }), 'allow');
  assert.equal(await verdict({ runId: 1002, sha: 'a'.repeat(40), workflow: 'lint.yml' }), 'allow');
  assert.equal(await verdict({ runId: 1001, attempt: 2, sha: 'a'.repeat(40) }), 'allow');
  assert.equal(await verdict({ runId: 1003, sha: 'b'.repeat(40) }), 'allow');
  const third = await decision(app, { runId: 1004, sha: 'c'.repeat(40) });
  assert.equal(third.verdict, 'block');
  assert.equal(third.rule, `budget:${hourly.id}`);
  assert.equal(third.explanation, 'This push would pass the hourly budget of acme/app: 2 of 2 pushes are used.');
  // A re-run of a push that is already counted still fits.
  assert.equal(await verdict({ runId: 1003, attempt: 2, sha: 'b'.repeat(40) }), 'allow');
  assert.equal((await db.budgetWindow.findFirstOrThrow()).pushes, 2);
});

test('a push counts once across its push and pull request runs, though their tokens name other commits', async (t) => {
  const { app, db } = await setup(t);
  await budget(db, { period: 'hour', limitPushes: 2 });
  const verdict = async (run: RunClaims) => (await decision(app, run)).verdict;
  const head = 'a'.repeat(40);
  // What GitHub's tokens say: a pull_request run is for the merge commit GitHub makes, a pull_request_target run for
  // the latest commit of the default branch. Their workflow_run webhooks name the head commit that was pushed.
  const merge = 'b'.repeat(40);
  const main = 'c'.repeat(40);
  for (const [id, event] of [
    [102, 'pull_request'],
    [103, 'pull_request_target'],
  ] as const) {
    const run = workflowRunEvent({ id, event, branch: 'feature', headSha: head, status: 'in_progress', conclusion: null });
    assert.equal((await deliver(app, 'workflow_run', run)).statusCode, 202);
  }
  await drain(db);

  assert.equal(await verdict({ runId: 101, branch: 'feature', sha: head }), 'allow');
  assert.equal(await verdict({ runId: 102, event: 'pull_request', headRef: 'feature', sha: merge }), 'allow');
  assert.equal(await verdict({ runId: 103, event: 'pull_request_target', headRef: 'feature', sha: main }), 'allow');
  assert.equal((await db.budgetWindow.findFirstOrThrow()).pushes, 1);

  // Until its webhook is in, a pull request run counts as a push of its own: too often, never not at all. Two
  // pull_request_target runs share the default branch's commit, so they are told apart by their run.
  assert.equal(await verdict({ runId: 104, event: 'pull_request_target', headRef: 'feature', sha: main }), 'allow');
  assert.equal(await verdict({ runId: 105, event: 'pull_request_target', headRef: 'feature', sha: main }), 'block');
  assert.equal(await verdict({ runId: 104, attempt: 2, event: 'pull_request_target', headRef: 'feature', sha: main }), 'allow');
  assert.equal((await db.budgetWindow.findFirstOrThrow()).pushes, 2);
});

test('a budget that only warns lets the run go on and says so', async (t) => {
  const { app, db } = await setup(t);
  const org = await budget(db, { scope: 'org', repository: undefined, onExceed: 'warn', limitUsd: 0.5 });
  const answer = await decision(app, {}, { estimate: 600_000 });
  assert.equal(answer.verdict, 'warn');
  assert.equal(answer.rule, `budget:${org.id}`);
  assert.equal(answer.explanation, 'This run passes the daily budget of acme, which only warns: $0.60 of $0.50 with this run.');
  assert.equal(answer.reservation?.usdMicros, 600_000);
});

test('the server holds what recent runs of the workflow cost when the estimate is lower', async (t) => {
  const { app, db } = await setup(t);
  await budget(db, { limitUsd: 10 });
  // Three finished runs of ci.yml, each with one 4-minute Linux job: $0.024 apiece.
  for (const id of [11, 12, 13]) {
    assert.equal((await deliver(app, 'workflow_job', workflowJobEvent({ id, runId: id }))).statusCode, 202);
    assert.equal((await deliver(app, 'workflow_run', workflowRunEvent({ id }))).statusCode, 202);
  }
  // A run of another workflow does not count.
  await deliver(app, 'workflow_job', workflowJobEvent({ id: 14, runId: 14, labels: ['macos-latest-xlarge'] }));
  await deliver(app, 'workflow_run', { ...workflowRunEvent({ id: 14 }), workflow_run: { ...workflowRunEvent({ id: 14 }).workflow_run, path: '.github/workflows/release.yml' } });
  await drain(db);

  assert.equal((await decision(app, { runId: 20 }, { estimate: 0 })).reservation?.usdMicros, 24_000);
  assert.equal((await decision(app, { runId: 21 })).reservation?.usdMicros, 24_000);
  assert.equal((await decision(app, { runId: 22 }, { estimate: 50_000 })).reservation?.usdMicros, 50_000);
  assert.equal((await decision(app, { runId: 23, workflow: 'release.yml' })).reservation?.usdMicros, 408_000);
});

test('the hold leaves out runs that did not run to the end, and a new workflow holds what the others cost', async (t) => {
  const { app, db } = await setup(t);
  await budget(db, { limitUsd: 10 });
  await budget(db, { scope: 'branch', limitPushes: 1 });
  const finished = async (id: number, conclusion: string, jobs: { labels: string[] }[], branch = 'main') => {
    for (const [i, { labels }] of jobs.entries()) {
      assert.equal((await deliver(app, 'workflow_job', workflowJobEvent({ id: id * 10 + i, runId: id, labels, conclusion, branch }))).statusCode, 202);
    }
    assert.equal((await deliver(app, 'workflow_run', workflowRunEvent({ id, conclusion, branch }))).statusCode, 202);
  };
  // Two runs of ci.yml that ran to the end, one of them failing, each with one 4-minute Linux job: $0.024 apiece.
  await finished(11, 'success', [{ labels: ['ubuntu-latest'] }]);
  await finished(12, 'failure', [{ labels: ['ubuntu-latest'] }]);
  // Runs that stopped early: one cancelled after a macOS job, one skipped before any job ran, and one a budget
  // stopped, whose second push of feature the branch budget refused.
  await finished(13, 'cancelled', [{ labels: ['macos-latest-xlarge'] }]);
  await finished(14, 'skipped', []);
  assert.equal((await decision(app, { runId: 30, branch: 'feature', sha: 'a'.repeat(40) })).verdict, 'allow');
  assert.equal((await decision(app, { runId: 15, branch: 'feature', sha: 'b'.repeat(40) })).verdict, 'block');
  await finished(15, 'failure', [{ labels: ['macos-latest-xlarge'] }], 'feature');
  await drain(db);

  assert.equal((await decision(app, { runId: 40 })).reservation?.usdMicros, 24_000);
  assert.equal((await decision(app, { runId: 41, workflow: 'lint.yml' })).reservation?.usdMicros, 24_000, 'a workflow with no run yet');
});

test('a branch budget counts each branch on its own, and not the default branch', async (t) => {
  const { app, db } = await setup(t);
  const perBranch = await budget(db, { scope: 'branch', limitPushes: 1 });
  const verdict = async (run: RunClaims) => (await decision(app, run)).verdict;

  assert.equal(await verdict({ runId: 1, branch: 'feature-a', sha: 'a'.repeat(40) }), 'allow');
  assert.equal(await verdict({ runId: 2, branch: 'feature-a', sha: 'b'.repeat(40) }), 'block');
  assert.equal(await verdict({ runId: 3, branch: 'feature-b', sha: 'c'.repeat(40) }), 'allow');
  // A pull request counts on its head branch.
  assert.equal(await verdict({ runId: 4, event: 'pull_request', headRef: 'feature-b', sha: 'd'.repeat(40) }), 'block');
  for (const runId of [5, 6, 7]) {
    const main = await decision(app, { runId, sha: String(runId).repeat(40) });
    assert.equal(main.verdict, 'allow');
    assert.deepEqual(main.budgets, []);
  }
  // One from a fork counts on the fork's branch, even one called main, which is not the default branch here.
  const fork = workflowRunEvent({ id: 8, event: 'pull_request_target', branch: 'main', headSha: 'e'.repeat(40), headRepository: 'alice/app', status: 'in_progress', conclusion: null });
  assert.equal((await deliver(app, 'workflow_run', fork)).statusCode, 202);
  await drain(db);
  const forked = await decision(app, { runId: 8, event: 'pull_request_target', headRef: 'main', sha: 'f'.repeat(40) });
  assert.equal(forked.verdict, 'allow');
  assert.equal(forked.budgets.length, 1);
  assert.equal(await verdict({ runId: 9, event: 'pull_request', headRef: 'main', sha: '9'.repeat(40) }), 'allow');
  const windows = await db.budgetWindow.findMany({ where: { budgetId: perBranch.id }, orderBy: { branch: 'asc' } });
  assert.deepEqual(
    windows.map((w) => [w.branch, w.pushes]),
    [
      ['alice/app:main', 1],
      ['feature-a', 1],
      ['feature-b', 1],
      ['main', 1],
    ],
  );
});

test("accounts never see or touch each other's budgets", async (t) => {
  const { app, db } = await setup(t);
  await budget(db, { scope: 'org', repository: undefined, onExceed: 'warn', limitPushes: 0 });
  const beta = { repository: 'beta/app', repositoryId: 9101, owner: 'beta', ownerId: 502, runId: 8001 };

  assert.equal((await decision(app, {}, { estimate: 1 })).verdict, 'warn');
  const other = await decision(app, beta, { estimate: 1 });
  assert.equal(other.verdict, 'allow');
  assert.deepEqual(other.budgets, []);

  // acme's key space and beta's are apart: the same key is a new request in beta/app.
  const acme = await decision(app, { runId: 7100 }, { estimate: 10_000, key: 'shared-key' });
  const betaAnswer = await decision(app, { ...beta, runId: 8100 }, { estimate: 10_000, key: 'shared-key' });
  assert.notEqual(acme.id, betaAnswer.id);

  // A run in beta cannot release acme's hold, nor learn that it exists.
  const release = async (run: RunClaims, id: string) =>
    app.inject({ method: 'POST', url: releasePath(id), headers: { authorization: `Bearer ${await runToken(run)}` } });
  const denied = await release({ ...beta, runId: 8100 }, acme.reservation!.id);
  assert.equal(denied.statusCode, 404);
  assert.equal(denied.json().detail, 'This run holds no such reservation.');
  // Nor can another run of acme.
  assert.equal((await release({ runId: 7101 }, acme.reservation!.id)).statusCode, 404);
  assert.equal((await db.reservation.findUniqueOrThrow({ where: { id: acme.reservation!.id } })).status, 'held');
});

test('a run that will not run after all gives back its dollars and its push', async (t) => {
  const { app, db } = await setup(t);
  await budget(db, { limitUsd: 1, limitPushes: 5 });
  const release = async (run: RunClaims, id: string) =>
    app.inject({ method: 'POST', url: releasePath(id), headers: { authorization: `Bearer ${await runToken(run)}` } });
  const window = () => db.budgetWindow.findFirstOrThrow({ select: { usedUsdMicros: true, pushes: true } });

  // Two workflows of one push: the first counts the push.
  const ci = await decision(app, { runId: 1 }, { estimate: 300_000 });
  const lint = await decision(app, { runId: 2, workflow: 'lint.yml' }, { estimate: 200_000 });
  assert.deepEqual(await window(), { usedUsdMicros: 500_000n, pushes: 1 });

  const res = await release({ runId: 1 }, ci.reservation!.id);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { id: ci.reservation!.id, status: 'released' });
  // The push stays, because lint still runs for it.
  assert.deepEqual(await window(), { usedUsdMicros: 200_000n, pushes: 1 });
  assert.equal((await release({ runId: 1 }, ci.reservation!.id)).statusCode, 200, 'releasing twice is the same as once');
  assert.deepEqual(await window(), { usedUsdMicros: 200_000n, pushes: 1 });

  await release({ runId: 2, workflow: 'lint.yml' }, lint.reservation!.id);
  assert.deepEqual(await window(), { usedUsdMicros: 0n, pushes: 0 });
  assert.equal(await db.windowPush.count(), 0);

  assert.equal((await release({ runId: 2 }, '00000000-0000-4000-8000-000000000000')).statusCode, 404);
  assert.equal((await release({ runId: 2 }, 'not-an-id')).statusCode, 404);

  // A run that finished keeps what it cost.
  const done = await decision(app, { runId: 3, sha: 'e'.repeat(40) }, { estimate: 100_000 });
  await deliver(app, 'workflow_run', workflowRunEvent({ id: 3 }));
  await drain(db);
  const late = await release({ runId: 3 }, done.reservation!.id);
  assert.equal(late.statusCode, 409);
  assert.equal(late.json().detail, 'The run already finished, so what it cost stays counted.');
});

test('when a run finishes, what its jobs cost takes the place of its estimate', async (t) => {
  const { app, db } = await setup(t);
  await budget(db, { limitUsd: 1 });
  const answer = await decision(app, {}, { estimate: 100_000 });
  const reservation = () => db.reservation.findUniqueOrThrow({ where: { id: answer.reservation!.id }, select: { status: true, usdMicros: true, measuredAt: true } });
  const used = async () => (await db.budgetWindow.findFirstOrThrow()).usedUsdMicros;
  const receive = async (event: string, payload: object) => {
    assert.equal((await deliver(app, event, payload)).statusCode, 202);
    await drain(db);
  };

  // A job that finishes while the run goes on changes nothing yet.
  await receive('workflow_job', workflowJobEvent({ id: 1 }));
  assert.equal((await reservation()).status, 'held');
  assert.equal(await used(), 100_000n);

  await receive('workflow_run', workflowRunEvent({ id: 7001 }));
  assert.deepEqual({ ...(await reservation()), measuredAt: null }, { status: 'committed', usdMicros: 24_000n, measuredAt: null });
  assert.notEqual((await reservation()).measuredAt, null);
  assert.equal(await used(), 24_000n);

  // A job whose webhook comes after the run's adds its cost: 4 minutes of Windows at $0.010.
  await receive('workflow_job', workflowJobEvent({ id: 2, labels: ['windows-latest'] }));
  assert.equal((await reservation()).usdMicros, 64_000n);
  assert.equal(await used(), 64_000n);
  // The same webhooks again change nothing.
  await receive('workflow_run', workflowRunEvent({ id: 7001 }));
  await receive('workflow_job', workflowJobEvent({ id: 2, labels: ['windows-latest'] }));
  assert.equal(await used(), 64_000n);
});

test('a released run still counts what its jobs cost, but not its push', async (t) => {
  const { app, db } = await setup(t);
  await budget(db, { limitUsd: 1, limitPushes: 5 });
  const window = () => db.budgetWindow.findFirstOrThrow({ select: { usedUsdMicros: true, pushes: true } });
  const answer = await decision(app, {}, { estimate: 300_000 });
  const token = await runToken();
  const res = await app.inject({ method: 'POST', url: releasePath(answer.reservation!.id), headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(await window(), { usedUsdMicros: 0n, pushes: 0 });

  // Its jobs ran all the same.
  await deliver(app, 'workflow_job', workflowJobEvent({ id: 1 }));
  await deliver(app, 'workflow_run', workflowRunEvent({ id: 7001 }));
  await drain(db);
  assert.deepEqual(await window(), { usedUsdMicros: 24_000n, pushes: 0 });
  await deliver(app, 'workflow_job', workflowJobEvent({ id: 2, labels: ['windows-latest'] }));
  await drain(db);
  assert.deepEqual(await window(), { usedUsdMicros: 64_000n, pushes: 0 });
  assert.equal((await db.reservation.findUniqueOrThrow({ where: { id: answer.reservation!.id } })).status, 'released');
  const again = await app.inject({ method: 'POST', url: releasePath(answer.reservation!.id), headers: { authorization: `Bearer ${token}` } });
  assert.equal(again.statusCode, 200);
  assert.deepEqual(await window(), { usedUsdMicros: 64_000n, pushes: 0 });
});

test('a run attempt that held nothing still counts what its jobs cost, in the windows it started in', async (t) => {
  const { app, db } = await setup(t);
  const daily = await budget(db, { limitUsd: 1, limitPushes: 5 });
  const perBranch = await budget(db, { scope: 'branch', limitUsd: 1 });
  const used = async (budgetId: string) => (await db.budgetWindow.findMany({ where: { budgetId }, select: { branch: true, usedUsdMicros: true, pushes: true } }));
  const receive = async (...events: [string, object][]) => {
    for (const [event, payload] of events) assert.equal((await deliver(app, event, payload)).statusCode, 202);
    await drain(db);
  };

  // The first attempt asks, and its job fails.
  await decision(app, { runId: 7001, branch: 'feature' }, { estimate: 100_000 });
  await receive(['workflow_job', workflowJobEvent({ id: 1, branch: 'feature', conclusion: 'failure' })], ['workflow_run', workflowRunEvent({ id: 7001, branch: 'feature', conclusion: 'failure' })]);
  assert.deepEqual(await used(daily.id), [{ branch: '', usedUsdMicros: 24_000n, pushes: 1 }]);

  // "Re-run failed jobs" runs the failed job again, but not the job that asks, which passed.
  const rerun = [
    ['workflow_job', workflowJobEvent({ id: 2, attempt: 2, branch: 'feature' })],
    ['workflow_run', workflowRunEvent({ id: 7001, attempt: 2, branch: 'feature', updatedAt: '2027-01-02T10:15:00Z' })],
  ] as [string, object][];
  await receive(...rerun);
  assert.deepEqual(await used(daily.id), [{ branch: '', usedUsdMicros: 48_000n, pushes: 1 }]);
  assert.deepEqual(await used(perBranch.id), [{ branch: 'feature', usedUsdMicros: 48_000n, pushes: 1 }]);
  // The same webhooks again change nothing, and a job whose webhook comes after its run's adds its cost.
  await receive(...rerun);
  await receive(['workflow_job', workflowJobEvent({ id: 3, attempt: 2, branch: 'feature', labels: ['windows-latest'] })]);
  assert.deepEqual(await used(daily.id), [{ branch: '', usedUsdMicros: 88_000n, pushes: 1 }]);

  // A workflow that leaves the action out counts too, on the default branch in no branch budget.
  await receive(['workflow_job', workflowJobEvent({ id: 4, runId: 7002 })], ['workflow_run', workflowRunEvent({ id: 7002 })]);
  assert.deepEqual(await used(daily.id), [{ branch: '', usedUsdMicros: 112_000n, pushes: 1 }]);
  assert.deepEqual(await used(perBranch.id), [{ branch: 'feature', usedUsdMicros: 88_000n, pushes: 1 }]);
  // A job that finishes while its run goes on waits for the run: it may still ask.
  await receive(['workflow_job', workflowJobEvent({ id: 5, runId: 7003 })]);
  assert.equal(await db.reservation.count({ where: { githubRunId: 7003n } }), 0);
});

test('a run not heard of again counts at its estimate, until its measured cost comes in', async (t) => {
  const { app, db } = await setup(t);
  await budget(db, { limitUsd: 1 });
  const answer = await decision(app, {}, { estimate: 100_000 });
  assert.equal(await expireReservations(db, new Date(NOW.getTime() + HOLD_MS - 1000)), 0);
  assert.equal(await expireReservations(db, new Date(NOW.getTime() + HOLD_MS)), 1);
  const expired = await db.reservation.findUniqueOrThrow({ where: { id: answer.reservation!.id } });
  assert.equal(expired.status, 'committed');
  assert.equal(expired.measuredAt, null);
  assert.equal((await db.budgetWindow.findFirstOrThrow()).usedUsdMicros, 100_000n);

  assert.equal((await deliver(app, 'workflow_job', workflowJobEvent({ id: 1 }))).statusCode, 202);
  assert.equal((await deliver(app, 'workflow_run', workflowRunEvent({ id: 7001 }))).statusCode, 202);
  await drain(db);
  assert.equal((await db.budgetWindow.findFirstOrThrow()).usedUsdMicros, 24_000n);
});

test('a backlog of webhooks does not keep reservations from expiring', async (t) => {
  const { app, db } = await setup(t);
  await budget(db, { limitUsd: 1 });
  const answer = await decision(app, {}, { estimate: 100_000 });
  for (const id of [1, 2, 3]) assert.equal((await deliver(app, 'workflow_job', workflowJobEvent({ id, runId: 9000 + id, status: 'in_progress' }))).statusCode, 202);

  const later = new Date(NOW.getTime() + HOLD_MS);
  const pending = () => db.webhookDelivery.count({ where: { status: 'pending' } });
  assert.equal(await workOnce(db, app.log, undefined, later, 2), true, 'a full batch, so more are waiting');
  assert.equal(await pending(), 1);
  assert.equal((await db.reservation.findUniqueOrThrow({ where: { id: answer.reservation!.id } })).status, 'committed');
  assert.equal(await workOnce(db, app.log, undefined, later, 2), false);
  assert.equal(await pending(), 0);
});

test('the default branch is found from the repository, and a repository the server knows too little of counts its branches', async (t) => {
  const { app, db } = await setup(t);
  await budget(db, { scope: 'branch', repository: 'acme/site', limitPushes: 5 });
  // acme/site's default branch is known from its run; forget it, as for a repository no run webhook came for yet.
  await db.repository.update({ where: { githubRepoId: BigInt(SITE.id) }, data: { defaultBranch: null } });
  const answer = await decision(app, { repository: 'acme/site', repositoryId: SITE.id });
  assert.equal(answer.budgets.length, 1);
  assert.equal(answer.budgets[0]?.pushes, 1);
});
