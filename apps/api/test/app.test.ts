import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { ConfigError, loadConfig } from '../src/config.ts';
import { Prisma } from '../src/generated/prisma/client.ts';
import { API_ROOT, testApp, testDatabase } from './helpers.ts';

test('the health check answers without asking the database', async (t) => {
  const { app } = await testApp(t);
  const res = await app.inject({ method: 'GET', url: '/v1/health' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { status: 'ok' });
});

test('errors leave as application/problem+json, and say nothing about the server', async (t) => {
  const { app } = await testApp(t);
  app.get('/v1/boom', async () => {
    throw new Error('password=hunter2 at db.internal:5432');
  });

  const missing = await app.inject({ method: 'GET', url: '/v1/nothing?token=abc' });
  assert.equal(missing.statusCode, 404);
  assert.match(missing.headers['content-type'] as string, /^application\/problem\+json/);
  assert.deepEqual(missing.json(), { type: 'about:blank', title: 'Not Found', status: 404, detail: 'There is no GET /v1/nothing.' });

  const failed = await app.inject({ method: 'GET', url: '/v1/boom' });
  assert.equal(failed.statusCode, 500);
  assert.match(failed.headers['content-type'] as string, /^application\/problem\+json/);
  assert.deepEqual(failed.json(), { type: 'about:blank', title: 'Internal Server Error', status: 500, detail: 'The server failed. The error was logged.' });
  assert.doesNotMatch(failed.body, /hunter2|db\.internal/);
});

test('a server that cannot start a transaction in time answers 503, so that the run asks again', async (t) => {
  const { app } = await testApp(t);
  // What Prisma throws when every connection stays busy for longer than maxWait, as seen with 50 runs of one
  // account asking at once on a loaded machine.
  const busy = new Prisma.PrismaClientKnownRequestError('Transaction API error: Unable to start a transaction in the given time.', {
    code: 'P2028',
    clientVersion: Prisma.prismaVersion.client,
  });
  app.get('/v1/busy', async () => {
    throw busy;
  });
  const res = await app.inject({ method: 'GET', url: '/v1/busy' });
  assert.equal(res.statusCode, 503);
  assert.equal(res.headers['retry-after'], '1');
  assert.deepEqual(res.json(), { type: 'about:blank', title: 'Service Unavailable', status: 503, detail: 'The server is too busy to answer now. Ask again.' });
});

test('the settings are checked at start, and every problem is named at once', () => {
  const secret = 'a-webhook-secret-of-some-length';
  const base = { DATABASE_URL: 'postgresql://db/pushfuse', PUSHFUSE_PUBLIC_URL: 'https://pushfuse.example.com', PUSHFUSE_WEBHOOK_SECRET: secret };
  assert.deepEqual(loadConfig(base), {
    databaseUrl: 'postgresql://db/pushfuse',
    publicUrl: 'https://pushfuse.example.com',
    webhookSecret: secret,
    worker: true,
    host: '0.0.0.0',
    port: 3000,
    logLevel: 'info',
  });
  assert.equal(loadConfig({ ...base, PUSHFUSE_WORKER: 'off' }).worker, false);
  assert.equal(loadConfig({ ...base, PUSHFUSE_PUBLIC_URL: 'http://localhost:3000' }).publicUrl, 'http://localhost:3000');
  assert.throws(
    () => loadConfig({ PORT: '99999', LOG_LEVEL: 'loud' }),
    (e: unknown) =>
      e instanceof ConfigError &&
      e.message ===
        'The server cannot start: DATABASE_URL is not set; PUSHFUSE_PUBLIC_URL is not set; PUSHFUSE_WEBHOOK_SECRET is not set; PORT should be a port number, not "99999"; LOG_LEVEL should be one of fatal, error, warn, info, debug, trace, silent, not "loud".',
  );
  assert.throws(
    () => loadConfig({ ...base, PUSHFUSE_PUBLIC_URL: 'http://pushfuse.example.com', PUSHFUSE_WEBHOOK_SECRET: 'short', PUSHFUSE_WORKER: 'yes' }),
    (e: unknown) =>
      e instanceof ConfigError &&
      e.message ===
        'The server cannot start: PUSHFUSE_PUBLIC_URL should be the https address the action calls, not "http://pushfuse.example.com"; PUSHFUSE_WEBHOOK_SECRET should be at least 16 characters; PUSHFUSE_WORKER should be "on" or "off", not "yes".',
  );
});

test('the migrations build exactly the schema in schema.prisma', async (t) => {
  const { url } = await testDatabase(t);
  const prisma = (...args: string[]) =>
    promisify(execFile)('npx', ['--no-install', 'prisma', ...args], { cwd: API_ROOT, env: { ...process.env, DATABASE_URL: url, PRISMA_HIDE_UPDATE_MESSAGE: '1' } });
  // Exit code 2 would mean a difference, and execFile rejects on it.
  const { stdout } = await prisma('migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code');
  assert.match(stdout, /No difference detected/);
});
