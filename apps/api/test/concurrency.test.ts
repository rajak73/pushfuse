import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { releasePath } from '@pushfuse/core/api';
import type { FastifyInstance } from 'fastify';
import { type Db, createDb } from '../src/db.ts';
import { drain } from '../src/webhooks/worker.ts';
import { budget, decision, setup, untilAnswered } from './asking.ts';
import { deliver, workflowJobEvent, workflowRunEvent } from './github.ts';
import { type RunClaims, runToken } from './oidc.ts';

const PARALLEL = 50;
/** A different commit, and so a different push, for each run. */
const sha = (i: number): string => i.toString(16).padStart(40, '0');
const runs = (make: (i: number) => RunClaims): RunClaims[] => Array.from({ length: PARALLEL }, (_, i) => make(i));
const count = <T>(items: T[], pick: (item: T) => boolean): number => items.filter(pick).length;

const release = (app: FastifyInstance, run: RunClaims, id: string) =>
  untilAnswered(async () => app.inject({ method: 'POST', url: releasePath(id), headers: { authorization: `Bearer ${await runToken(run)}` } }));

/**
 * In every window, a push counts once while a run of it still holds the window, and not at all once none does:
 * the window's count, its pushes, the runs alive for them and the runs that count them all agree.
 */
async function assertPushesAgree(db: Db): Promise<number[]> {
  const windows = await db.$queryRaw<{ pushes: number; counted: number; alive: number; owners: number }[]>`
    SELECT w.pushes,
      (SELECT count(*) FROM window_push p WHERE p.window_id = w.id)::int AS counted,
      (SELECT count(DISTINCT rw.push) FROM reservation_window rw JOIN reservation r ON r.id = rw.reservation_id
        WHERE rw.window_id = w.id AND r.status <> 'released')::int AS alive,
      (SELECT count(*) FROM reservation_window rw WHERE rw.window_id = w.id AND rw.counts_push)::int AS owners
    FROM budget_window w ORDER BY w.budget_id`;
  for (const w of windows) assert.deepEqual([w.counted, w.alive, w.owners], [w.pushes, w.pushes, w.pushes], JSON.stringify(windows));
  return windows.map((w) => w.pushes);
}

/** Wait until as many transactions of the test database wait for a lock. */
async function untilWaiting(db: Db, transactions: number): Promise<void> {
  for (let tries = 0; tries < 400; tries++) {
    const [row] = await db.$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    if (row!.waiting >= transactions) return;
    await sleep(25);
  }
  assert.fail(`${transactions} transactions never came to wait for a lock`);
}

/** Two budgets, so that every run holds two windows. */
async function twoBudgets(db: Db): Promise<void> {
  await budget(db, { limitPushes: 1000 });
  await budget(db, { scope: 'org', repository: undefined, period: 'hour', limitPushes: 1000 });
}

const PUSHES = PARALLEL / 2;
/** The ci and lint workflows of one push each. */
const ci = (i: number): RunClaims => ({ runId: 1000 + i, sha: sha(i) });
const lint = (i: number): RunClaims => ({ runId: 2000 + i, sha: sha(i), workflow: 'lint.yml' });

test(`${PARALLEL} decisions at once never pass a push limit`, async (t) => {
  const { app, db } = await setup(t);
  const hourly = await budget(db, { period: 'hour', limitPushes: 10 });
  const answers = await Promise.all(runs((i) => ({ runId: 100 + i, sha: sha(i) })).map((run) => decision(app, run)));

  assert.equal(count(answers, (a) => a.verdict === 'allow'), 10);
  assert.equal(count(answers, (a) => a.verdict === 'block' && a.rule === `budget:${hourly.id}`), PARALLEL - 10);
  const window = await db.budgetWindow.findFirstOrThrow();
  assert.equal(window.pushes, 10);
  assert.equal(await db.windowPush.count(), 10);
  assert.equal(await db.reservation.count(), 10);
  assert.equal(await db.decision.count(), PARALLEL);
});

test(`${PARALLEL} decisions at once never pass a dollar limit`, async (t) => {
  const { app, db } = await setup(t);
  await budget(db, { limitUsd: 1 });
  const answers = await Promise.all(runs((i) => ({ runId: 100 + i, sha: sha(i) })).map((run) => decision(app, run, { estimate: 70_000 })));

  // $1 holds 14 runs of $0.07, and not 15.
  assert.equal(count(answers, (a) => a.verdict === 'allow'), 14);
  assert.equal((await db.budgetWindow.findFirstOrThrow()).usedUsdMicros, 980_000n);
  const held = await db.reservation.aggregate({ _sum: { usdMicros: true }, _count: true });
  assert.deepEqual(held, { _sum: { usdMicros: 980_000n }, _count: 14 });
});

test(`${PARALLEL} decisions at once across several budgets pass none of them`, async (t) => {
  const { app, db } = await setup(t);
  const org = await budget(db, { scope: 'org', repository: undefined, limitUsd: 1 });
  const perBranch = await budget(db, { scope: 'branch', limitPushes: 3 });
  const answers = await Promise.all(
    runs((i) => ({ runId: 100 + i, sha: sha(i), branch: `feature-${i % 5}` })).map((run) => decision(app, run, { estimate: 80_000 })),
  );

  // The org's $1 holds 12 runs of $0.08, fewer than the 15 pushes the five branch windows hold, so it decides.
  assert.equal(count(answers, (a) => a.verdict === 'allow'), 12);
  const orgWindow = await db.budgetWindow.findFirstOrThrow({ where: { budgetId: org.id } });
  assert.equal(orgWindow.usedUsdMicros, 960_000n);
  assert.equal(orgWindow.pushes, 12);
  const branches = await db.budgetWindow.findMany({ where: { budgetId: perBranch.id } });
  assert.ok(branches.every((w) => w.pushes <= 3), JSON.stringify(branches.map((w) => [w.branch, w.pushes])));
  assert.equal(branches.reduce((sum, w) => sum + w.pushes, 0), 12);
  assert.equal(branches.reduce((sum, w) => sum + w.usedUsdMicros, 0n), 960_000n);
});

test(`two servers on their own connection pools share the limits of ${PARALLEL} decisions at once`, async (t) => {
  const first = await setup(t);
  const other = createDb(first.url);
  t.after(() => other.$disconnect());
  const second = await setup(t, other);
  await budget(first.db, { period: 'hour', limitPushes: 10, limitUsd: 5 });

  const answers = await Promise.all(
    runs((i) => ({ runId: 100 + i, sha: sha(i) })).map((run, i) => decision(i % 2 ? second.app : first.app, run, { estimate: 100_000 })),
  );
  assert.equal(count(answers, (a) => a.verdict === 'allow'), 10);
  const window = await first.db.budgetWindow.findFirstOrThrow();
  assert.equal(window.pushes, 10);
  assert.equal(window.usedUsdMicros, 1_000_000n);
});

test(`the ${PARALLEL} runs of ${PUSHES} pushes give their pushes back at once, and no push is kept or lost`, async (t) => {
  const { app, db } = await setup(t);
  await twoBudgets(db);
  const pushes = Array.from({ length: PUSHES }, (_, i) => i);
  const held = await Promise.all(pushes.flatMap((i) => [ci(i), lint(i)]).map(async (run) => ({ run, answer: await decision(app, run) })));
  assert.deepEqual(await assertPushesAgree(db), [PUSHES, PUSHES]);

  const released = await Promise.all(held.map(({ run, answer }) => release(app, run, answer.reservation!.id)));
  assert.deepEqual(released.map((r) => r.statusCode), held.map(() => 200));
  assert.deepEqual(await assertPushesAgree(db), [0, 0]);
});

test(`${PUSHES} runs give their pushes back while another workflow of each push asks, and every push stays counted once`, async (t) => {
  const { app, db } = await setup(t);
  await twoBudgets(db);
  const pushes = Array.from({ length: PUSHES }, (_, i) => i);
  const first = await Promise.all(pushes.map((i) => decision(app, ci(i))));

  const [released, asked] = await Promise.all([
    Promise.all(pushes.map((i) => release(app, ci(i), first[i]!.reservation!.id))),
    Promise.all(pushes.map((i) => decision(app, lint(i)))),
  ]);
  assert.deepEqual(released.map((r) => r.statusCode), pushes.map(() => 200));
  assert.ok(asked.every((a) => a.verdict === 'allow'));
  assert.deepEqual(await assertPushesAgree(db), [PUSHES, PUSHES]);
});

test('a run that asks while another run of its push gives the push back finds the push counted', async (t) => {
  const { app, db, url } = await setup(t);
  await twoBudgets(db);
  const held = await decision(app, ci(0));
  const blocker = createDb(url);
  t.after(() => blocker.$disconnect());

  // Hold every window, so that the release waits in the first one and the other workflow asks while it waits.
  const [released, asked] = await blocker.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM budget_window FOR UPDATE`;
      const releasing = release(app, ci(0), held.reservation!.id);
      await untilWaiting(db, 1);
      const asking = decision(app, lint(0));
      await untilWaiting(db, 2);
      return [releasing, asking] as const;
    },
    { timeout: 15_000 },
  );
  assert.equal((await released).statusCode, 200);
  assert.equal((await asked).verdict, 'allow');
  assert.deepEqual(await assertPushesAgree(db), [1, 1]);
});

test('a run that finishes while its decision is still being made is settled at what it holds', async (t) => {
  const { app, db, url } = await setup(t);
  await twoBudgets(db);
  // Another push makes the windows, so that they can be held. The run's job finishes before the run does.
  await decision(app, ci(1));
  assert.equal((await deliver(app, 'workflow_job', workflowJobEvent({ id: 9001, runId: ci(0).runId }))).statusCode, 202);
  await drain(db);
  const blocker = createDb(url);
  t.after(() => blocker.$disconnect());

  // Hold every window, so that the decision waits in the first one while the run's completed webhook is applied.
  const [asked, drained] = await blocker.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM budget_window FOR UPDATE`;
      const asking = decision(app, ci(0));
      await untilWaiting(db, 1);
      assert.equal((await deliver(app, 'workflow_run', workflowRunEvent({ id: ci(0).runId, headSha: sha(0) }))).statusCode, 202);
      const draining = drain(db);
      await untilWaiting(db, 2);
      return [asking, draining] as const;
    },
    { timeout: 15_000 },
  );
  assert.equal((await asked).verdict, 'allow');
  await drained;
  assert.equal(await db.webhookDelivery.count({ where: { status: { not: 'done' } } }), 0);
  const held = await db.reservation.findMany({ where: { githubRunId: BigInt(ci(0).runId!) }, select: { status: true, usdMicros: true } });
  assert.deepEqual(held, [{ status: 'committed', usdMicros: 24_000n }]);
  const windows = await db.budgetWindow.findMany({ orderBy: { budgetId: 'asc' }, select: { usedUsdMicros: true } });
  assert.deepEqual(windows, [{ usedUsdMicros: 24_000n }, { usedUsdMicros: 24_000n }]);
});

test(`${PARALLEL} decisions at once for several agents pass no agent's limit, and give their windows back`, async (t) => {
  const { app, db } = await setup(t);
  const each = await budget(db, { scope: 'agent', repository: undefined, period: 'hour', limitPushes: 5 });
  const claude = [{ kind: 'co-author' as const, value: 'noreply@anthropic.com' }];
  // Copilot's runs, Claude's, and runs that point to both, which count for claude, copilot and unknown at once.
  const kinds = [
    { claims: { actor: 'Copilot' }, evidence: [], agents: ['copilot'] },
    { claims: {}, evidence: claude, agents: ['claude'] },
    { claims: { branch: 'copilot/fix' }, evidence: claude, agents: ['claude', 'copilot', 'unknown'] },
  ];
  const asked = runs((i) => ({ runId: 100 + i, sha: sha(i), ...kinds[i % 3]!.claims })).map((run, i) => ({ run, ...kinds[i % 3]! }));
  const answers = await Promise.all(asked.map(({ run, evidence }) => decision(app, run, { evidence })));

  const allowed = asked.filter((_, i) => answers[i]!.verdict === 'allow');
  const windows = await db.budgetWindow.findMany({ where: { budgetId: each.id } });
  const pushes = (agent: string): number => windows.find((w) => w.agent === agent)?.pushes ?? 0;
  // Enough runs of Claude and of Copilot alone ask to fill their windows, whichever get in first.
  assert.deepEqual([pushes('claude'), pushes('copilot')], [5, 5]);
  assert.ok(pushes('unknown') <= 5);
  for (const agent of ['claude', 'copilot', 'unknown']) assert.equal(pushes(agent), count(allowed, (a) => a.agents.includes(agent)), agent);
  await assertPushesAgree(db);

  await Promise.all(answers.flatMap((a, i) => (a.reservation ? [release(app, asked[i]!.run, a.reservation.id)] : [])));
  assert.ok((await assertPushesAgree(db)).every((n) => n === 0));
});
