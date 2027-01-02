import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REDACTED } from '../src/app.ts';
import { deliver, sign, workflowJobEvent } from './github.ts';
import { testApp } from './helpers.ts';

const URL = '/v1/webhooks/github';

test('a signed delivery is stored and answered at once with 202', async (t) => {
  const { app, db } = await testApp(t);
  const res = await deliver(app, 'workflow_job', workflowJobEvent(), { id: 'delivery-1' });

  assert.equal(res.statusCode, 202);
  assert.deepEqual(res.json(), { delivery: 'delivery-1', duplicate: false });
  const [row, ...rest] = await db.webhookDelivery.findMany();
  assert.equal(rest.length, 0);
  assert.equal(row?.deliveryId, 'delivery-1');
  assert.equal(row?.event, 'workflow_job');
  assert.equal(row?.action, 'completed');
  assert.equal(row?.githubInstallationId, 1001n);
  assert.equal(row?.status, 'pending');
  assert.deepEqual(row?.payload, workflowJobEvent());
});

test('a replayed webhook is stored once, even when the copies arrive together', async (t) => {
  const { app, db } = await testApp(t);
  const first = await deliver(app, 'workflow_job', workflowJobEvent(), { id: 'same' });
  const again = await deliver(app, 'workflow_job', workflowJobEvent(), { id: 'same' });
  assert.equal(first.statusCode, 202);
  assert.equal(again.statusCode, 202);
  assert.deepEqual(again.json(), { delivery: 'same', duplicate: true });

  // A copy with other contents under the same id is still the same delivery: the first one stays.
  const changed = await deliver(app, 'workflow_job', workflowJobEvent({ conclusion: 'failure' }), { id: 'same' });
  assert.deepEqual(changed.json(), { delivery: 'same', duplicate: true });

  const burst = await Promise.all(Array.from({ length: 10 }, () => deliver(app, 'workflow_job', workflowJobEvent({ id: 8002 }), { id: 'burst' })));
  assert.ok(burst.every((res) => res.statusCode === 202));
  assert.equal(burst.filter((res) => res.json().duplicate === false).length, 1);

  const rows = await db.webhookDelivery.findMany({ orderBy: { deliveryId: 'asc' } });
  assert.deepEqual(
    rows.map((row) => row.deliveryId),
    ['burst', 'same'],
  );
  assert.equal((rows[1]?.payload as { workflow_job: { conclusion: string } }).workflow_job.conclusion, 'success');
});

test('a delivery without a valid signature is refused before its body is read', async (t) => {
  const { app, db } = await testApp(t);
  const body = JSON.stringify(workflowJobEvent());
  const headers = { 'content-type': 'application/json', 'x-github-event': 'workflow_job', 'x-github-delivery': 'forged' };
  const post = (extra: Record<string, string>, payload: string = body) => app.inject({ method: 'POST', url: URL, headers: { ...headers, ...extra }, payload });

  const refused = [
    await post({}),
    await post({ 'x-hub-signature': `sha1=${'0'.repeat(40)}` }),
    await post({ 'x-hub-signature-256': sign(body, 'another-secret-of-length') }),
    await post({ 'x-hub-signature-256': sign(`${body} `) }),
    await post({ 'x-hub-signature-256': sign(body).toUpperCase() }),
    await post({ 'x-hub-signature-256': sign(body).slice(0, -1) }),
    await post({ 'x-hub-signature-256': 'sha256=' }),
    await post({ 'x-hub-signature-256': sign('') }, 'not json'),
    await app.inject({ method: 'POST', url: URL, headers: { 'x-github-event': 'ping', 'x-github-delivery': 'empty' } }),
  ];
  for (const res of refused) {
    assert.equal(res.statusCode, 401);
    assert.match(res.headers['content-type'] as string, /^application\/problem\+json/);
    assert.equal(res.json().detail, 'X-Hub-Signature-256 is missing or does not match the body and the webhook secret.');
  }
  assert.equal(await db.webhookDelivery.count(), 0);
});

test('a signed delivery still has to be a JSON object with GitHub headers', async (t) => {
  const { app, db } = await testApp(t);
  const post = (payload: string, headers: Record<string, string> = { 'x-github-event': 'ping', 'x-github-delivery': 'd' }, type = 'application/json') =>
    app.inject({ method: 'POST', url: URL, headers: { 'content-type': type, 'x-hub-signature-256': sign(payload), ...headers }, payload });

  for (const payload of ['{"zen": ', '[1, 2]', '"text"', 'null']) {
    const res = await post(payload);
    assert.equal(res.statusCode, 400, payload);
    assert.equal(res.json().detail, 'The body is not a JSON object.');
  }
  const incomplete: Record<string, string>[] = [{ 'x-github-event': 'ping' }, { 'x-github-delivery': 'd' }, { 'x-github-event': '', 'x-github-delivery': 'd' }];
  for (const headers of incomplete) {
    const res = await post('{}', headers);
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().detail, 'A GitHub webhook has X-GitHub-Event and X-GitHub-Delivery headers.');
  }
  const form = await post('payload=%7B%7D', undefined, 'application/x-www-form-urlencoded');
  assert.equal(form.statusCode, 415);
  assert.equal(await db.webhookDelivery.count(), 0);

  const typed = await post('{"zen":"Keep it logically awesome."}', undefined, 'application/json; charset=utf-8');
  assert.equal(typed.statusCode, 202);
});

test('large deliveries are accepted, and U+0000, which Postgres cannot keep, is dropped', async (t) => {
  const { app, db } = await testApp(t);
  const big = { ...workflowJobEvent(), padding: 'x'.repeat(1024 * 1024) };
  assert.equal((await deliver(app, 'workflow_job', big, { id: 'big' })).statusCode, 202);

  const nul = { ...workflowJobEvent(), head_commit: { message: 'a\u0000b', note: 'a literal \\u0000 stays' } };
  assert.equal((await deliver(app, 'workflow_job', nul, { id: 'nul' })).statusCode, 202);
  const stored = await db.webhookDelivery.findUniqueOrThrow({ where: { deliveryId: 'nul' } });
  assert.deepEqual((stored.payload as typeof nul).head_commit, { message: 'ab', note: 'a literal \\u0000 stays' });
});

test('the signature header never reaches the log', async (t) => {
  const lines: string[] = [];
  const { app } = await testApp(t, {
    // Fastify leaves headers out of its request logs. A serializer that puts them in must still not log the signature.
    logger: { level: 'info', redact: REDACTED, serializers: { req: (req: { headers: object }) => ({ headers: req.headers }) }, stream: { write: (line: string) => lines.push(line) } },
  });
  const res = await deliver(app, 'ping', { zen: 'Speak like a human.' });
  assert.equal(res.statusCode, 202);
  const logged = lines.join('');
  assert.match(logged, /x-github-event/);
  assert.doesNotMatch(logged, /sha256=/);
});
