import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createDb } from '../src/db.ts';
import { MAX_ATTEMPTS, drain } from '../src/webhooks/worker.ts';
import {
  APP,
  DOCS,
  SITE,
  deliver,
  installationEvent,
  installationRepositoriesEvent,
  workflowJobEvent,
  workflowRunEvent,
} from './github.ts';
import { testApp } from './helpers.ts';

type Setup = Awaited<ReturnType<typeof testApp>>;

/** A time the worker sees as past, whatever the clocks of this process and the database say. */
const due = () => new Date(Date.now() - 60_000);

/** Deliver webhooks in order and process them all. */
async function receive({ app, db }: Setup, ...events: [string, object][]): Promise<void> {
  for (const [event, payload] of events) assert.equal((await deliver(app, event, payload)).statusCode, 202);
  await drain(db);
}

const repositories = (setup: Setup) =>
  setup.db.repository.findMany({ orderBy: { githubRepoId: 'asc' }, select: { fullName: true, private: true, defaultBranch: true, removedAt: true } });

test('installation webhooks keep the account, the installation and its repositories in step', async (t) => {
  const setup = await testApp(t);
  const { db } = setup;
  await receive(setup, ['installation', installationEvent('created', [APP, SITE])]);

  const org = await db.org.findUniqueOrThrow({ where: { githubAccountId: 501n } });
  assert.equal(org.login, 'acme');
  assert.equal(org.kind, 'org');
  const installation = await db.installation.findUniqueOrThrow({ where: { githubInstallationId: 1001n } });
  assert.equal(installation.orgId, org.id);
  assert.deepEqual(installation.permissions, { actions: 'read', metadata: 'read' });
  assert.deepEqual(await repositories(setup), [
    { fullName: 'acme/app', private: true, defaultBranch: null, removedAt: null },
    { fullName: 'acme/site', private: false, defaultBranch: null, removedAt: null },
  ]);

  await receive(setup, ['installation', installationEvent('suspend', [], { suspended_at: '2027-01-02T11:00:00Z' })]);
  assert.deepEqual((await db.installation.findFirstOrThrow()).suspendedAt, new Date('2027-01-02T11:00:00Z'));
  await receive(setup, ['installation', installationEvent('unsuspend')]);
  assert.equal((await db.installation.findFirstOrThrow()).suspendedAt, null);

  await receive(setup, ['installation_repositories', installationRepositoriesEvent('added', [DOCS], [SITE])]);
  const afterChange = await repositories(setup);
  assert.deepEqual(
    afterChange.map((repo) => [repo.fullName, repo.removedAt === null]),
    [
      ['acme/app', true],
      ['acme/site', false],
      ['acme/docs', true],
    ],
  );

  // A workflow webhook fills in what the installation webhooks leave out, and does not bring back a removed repository.
  await receive(setup, ['workflow_run', workflowRunEvent({ repo: SITE })], ['workflow_run', workflowRunEvent({ id: 7002 })]);
  const filled = await repositories(setup);
  assert.equal(filled[0]?.defaultBranch, 'main');
  assert.notEqual(filled[1]?.removedAt, null);

  await receive(setup, ['installation', installationEvent('deleted')]);
  assert.notEqual((await db.installation.findFirstOrThrow()).removedAt, null);
  assert.ok((await repositories(setup)).every((repo) => repo.removedAt !== null));

  // Installing again gives a new installation, and the repositories it lists are back.
  await receive(setup, ['installation', installationEvent('created', [APP], { id: 1002 })]);
  assert.deepEqual(
    (await repositories(setup)).map((repo) => [repo.fullName, repo.removedAt === null]),
    [
      ['acme/app', true],
      ['acme/site', false],
      ['acme/docs', false],
    ],
  );
  assert.equal(await db.org.count(), 1);
  assert.equal(await db.webhookDelivery.count({ where: { status: { not: 'done' } } }), 0);
});

test('an installation webhook applied late, as one that failed and is tried again, never undoes a newer one', async (t) => {
  const setup = await testApp(t);
  const { db } = setup;
  await receive(setup, ['installation', installationEvent('created', [APP, SITE])]);
  /** Deliver a webhook that fails at first, and is tried again only once the next one is in. */
  const late = async (event: string, payload: object, next: [string, object]) => {
    const id = randomUUID();
    assert.equal((await deliver(setup.app, event, payload, { id })).statusCode, 202);
    await db.webhookDelivery.update({ where: { deliveryId: id }, data: { attempts: 1, error: 'connection reset', nextAttemptAt: new Date(Date.now() + 60_000) } });
    await receive(setup, next);
    await db.webhookDelivery.update({ where: { deliveryId: id }, data: { nextAttemptAt: due() } });
    assert.equal(await drain(db), 1);
  };
  const site = () => db.repository.findUniqueOrThrow({ where: { githubRepoId: BigInt(SITE.id) } });

  await late('installation', installationEvent('suspend', [], { suspended_at: '2027-01-02T11:00:00Z' }), ['installation', installationEvent('unsuspend')]);
  assert.equal((await db.installation.findFirstOrThrow()).suspendedAt, null);
  await late('installation_repositories', installationRepositoriesEvent('removed', [], [SITE]), ['installation_repositories', installationRepositoriesEvent('added', [SITE], [])]);
  assert.equal((await site()).removedAt, null);
  await late('installation_repositories', installationRepositoriesEvent('added', [DOCS], []), ['installation', installationEvent('deleted')]);
  assert.notEqual((await db.installation.findFirstOrThrow()).removedAt, null);
  assert.notEqual((await site()).removedAt, null);
  assert.equal(await db.webhookDelivery.count({ where: { status: { not: 'done' } } }), 0);
});

test('a workflow run delivered late never undoes a newer one', async (t) => {
  const setup = await testApp(t);
  await receive(
    setup,
    ['workflow_run', workflowRunEvent({ status: 'completed', conclusion: 'failure', updatedAt: '2027-01-02T10:05:00Z' })],
    ['workflow_run', workflowRunEvent({ status: 'in_progress', conclusion: null, updatedAt: '2027-01-02T10:01:00Z' })],
    ['workflow_run', workflowRunEvent({ attempt: 2, status: 'in_progress', conclusion: null, updatedAt: '2027-01-02T10:07:00Z' })],
  );
  const runs = await setup.db.workflowRun.findMany({ orderBy: { runAttempt: 'asc' } });
  assert.deepEqual(
    runs.map((run) => [run.runAttempt, run.status, run.conclusion, run.workflowPath, run.headBranch, run.headRepository, run.actor]),
    [
      [1, 'completed', 'failure', '.github/workflows/ci.yml', 'main', 'acme/app', 'octocat'],
      [2, 'in_progress', null, '.github/workflows/ci.yml', 'main', 'acme/app', 'octocat'],
    ],
  );
});

test('a finished job is written once to the cost ledger, at the price GitHub bills', async (t) => {
  const setup = await testApp(t);
  const { db } = setup;
  await receive(
    setup,
    // A job can arrive before its run, and a late "in_progress" cannot undo "completed".
    ['workflow_job', workflowJobEvent({ status: 'in_progress' })],
    ['workflow_job', workflowJobEvent()],
    ['workflow_job', workflowJobEvent({ status: 'in_progress' })],
    // GitHub sends each event once per delivery id; the same job in a second delivery is still one cost.
    ['workflow_job', workflowJobEvent()],
    // A standard runner in a public repository is free, but its minutes count.
    ['workflow_job', workflowJobEvent({ id: 8002, labels: ['windows-latest'], repo: SITE })],
    // Larger runners are billed in public repositories too.
    ['workflow_job', workflowJobEvent({ id: 8003, labels: ['macos-latest-xlarge'], repo: SITE })],
    // Self-hosted and skipped jobs cost nothing and leave no row.
    ['workflow_job', workflowJobEvent({ id: 8004, labels: ['self-hosted', 'linux'] })],
    ['workflow_job', workflowJobEvent({ id: 8005, conclusion: 'skipped', startedAt: null })],
  );

  const job = await db.job.findUniqueOrThrow({ where: { githubJobId: 8001n } });
  assert.equal(job.status, 'completed');
  assert.deepEqual(job.completedAt, new Date('2027-01-02T10:03:20Z'));
  assert.deepEqual(job.labels, ['ubuntu-latest']);
  assert.equal(await db.workflowRun.count(), 0);

  const entries = await db.costEntry.findMany({ orderBy: { reference: 'asc' }, include: { repository: { select: { fullName: true } } } });
  assert.deepEqual(
    entries.map((e) => [e.reference, e.repository.fullName, e.source, e.minutes, e.usdMicros, e.branch, e.githubRunId, e.priceVersion]),
    [
      ['job:8001', 'acme/app', 'measured', 4, 24_000n, 'main', 7001n, '2026-12-30'],
      ['job:8002', 'acme/site', 'measured', 4, 0n, 'main', 7001n, '2026-12-30'],
      ['job:8003', 'acme/site', 'measured', 4, 408_000n, 'main', 7001n, '2026-12-30'],
    ],
  );
  assert.deepEqual(entries[0]?.occurredAt, new Date('2027-01-02T10:03:20Z'));
});

test('the cost ledger is append-only', async (t) => {
  const setup = await testApp(t);
  await receive(setup, ['workflow_job', workflowJobEvent()]);
  await assert.rejects(setup.db.costEntry.updateMany({ data: { usdMicros: 0n } }), /cost_entry rows are never changed/);
  assert.equal((await setup.db.costEntry.findFirstOrThrow()).usdMicros, 24_000n);
  // Removing an account's data still works.
  await setup.db.org.deleteMany();
  assert.equal(await setup.db.costEntry.count(), 0);
});

test('two workers side by side process every delivery exactly once', async (t) => {
  const setup = await testApp(t);
  const other = createDb(setup.url);
  t.after(() => other.$disconnect());
  const jobs = 40;
  for (let id = 1; id <= jobs; id++) assert.equal((await deliver(setup.app, 'workflow_job', workflowJobEvent({ id }))).statusCode, 202);

  const [a, b] = await Promise.all([drain(setup.db), drain(other)]);
  assert.equal(a + b, jobs);
  const deliveries = await setup.db.webhookDelivery.findMany({ select: { status: true, attempts: true, error: true } });
  assert.deepEqual(new Set(deliveries.map((d) => JSON.stringify(d))), new Set([JSON.stringify({ status: 'done', attempts: 1, error: null })]));
  assert.equal(await setup.db.costEntry.count(), jobs);
  assert.equal(await setup.db.org.count(), 1);
  assert.equal(await setup.db.repository.count(), 1);
});

test('a delivery that fails is tried again later, and one that cannot work fails at once', async (t) => {
  const setup = await testApp(t);
  const { db } = setup;
  // The database refuses new runs for now, as it might during an outage or a lock timeout.
  await db.$executeRawUnsafe(`CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'not now'; END; $$`);
  await db.$executeRawUnsafe('CREATE TRIGGER refuse BEFORE INSERT ON workflow_run FOR EACH ROW EXECUTE FUNCTION refuse()');

  await receive(setup, ['workflow_run', workflowRunEvent()]);
  const failed = await db.webhookDelivery.findFirstOrThrow({ where: { event: 'workflow_run' } });
  assert.equal(failed.status, 'pending');
  assert.equal(failed.attempts, 1);
  assert.match(failed.error ?? '', /not now/);
  const wait = (failed.nextAttemptAt.getTime() - Date.now()) / 1000;
  assert.ok(wait > 25 && wait <= 30, `next attempt in ${wait} s`);
  assert.equal(await drain(db), 0, 'not due yet');
  // Nothing the failed attempt did was kept.
  assert.equal(await db.org.count(), 0);

  // After the last attempt a person has to look at it.
  await db.webhookDelivery.update({ where: { id: failed.id }, data: { attempts: MAX_ATTEMPTS - 2, nextAttemptAt: due() } });
  await drain(db);
  assert.equal((await db.webhookDelivery.findUniqueOrThrow({ where: { id: failed.id } })).status, 'pending');
  await db.webhookDelivery.update({ where: { id: failed.id }, data: { nextAttemptAt: due() } });
  await drain(db);
  const given = await db.webhookDelivery.findUniqueOrThrow({ where: { id: failed.id } });
  assert.equal(given.status, 'failed');
  assert.equal(given.attempts, MAX_ATTEMPTS);

  // Once the database takes writes again, the next due attempt goes through.
  await db.$executeRawUnsafe('DROP TRIGGER refuse ON workflow_run');
  await receive(setup, ['workflow_run', workflowRunEvent({ id: 7002 })]);
  assert.equal(await db.workflowRun.count(), 1);

  // A payload without what the server needs fails on its first attempt, and says what is missing.
  const broken = workflowJobEvent();
  delete (broken.workflow_job as { run_id?: number }).run_id;
  await receive(setup, ['workflow_job', broken], ['ping', { zen: 'Design for failure.' }]);
  const rows = await db.webhookDelivery.findMany({ where: { event: { in: ['workflow_job', 'ping'] } }, orderBy: { event: 'asc' } });
  assert.deepEqual(
    rows.map((row) => [row.event, row.status, row.attempts, row.error]),
    [
      ['ping', 'done', 1, null],
      ['workflow_job', 'failed', 1, 'workflow_job.run_id should be a GitHub id'],
    ],
  );
});

test('a worker told to stop finishes the delivery in hand and takes no more', async (t) => {
  const setup = await testApp(t);
  for (let id = 1; id <= 3; id++) await deliver(setup.app, 'workflow_job', workflowJobEvent({ id }));
  const stop = new AbortController();
  stop.abort();
  assert.equal(await drain(setup.db, undefined, stop.signal), 0);
  assert.equal(await setup.db.webhookDelivery.count({ where: { status: 'pending' } }), 3);
  assert.equal(await drain(setup.db), 3);
});
