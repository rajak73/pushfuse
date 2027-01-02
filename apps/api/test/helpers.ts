import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { type Deps, buildApp } from '../src/app.ts';
import type { Config } from '../src/config.ts';
import { type Db, createDb } from '../src/db.ts';
import { AUDIENCE, testTokens } from './oidc.ts';

export const API_ROOT = join(import.meta.dirname, '..');
const MIGRATIONS = join(API_ROOT, 'prisma/migrations');

/** The migrations in the order Prisma applies them. */
const migrations = (): string[] =>
  readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => readFileSync(join(MIGRATIONS, name, 'migration.sql'), 'utf8'));

function adminUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('Set TEST_DATABASE_URL to Postgres as a user that may create databases, for example postgresql://postgres:postgres@localhost:5432/postgres');
  return url;
}

async function asAdmin(sql: string): Promise<void> {
  const client = new pg.Client({ connectionString: adminUrl() });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

export interface TestDatabase {
  db: Db;
  url: string;
}

/**
 * A new database with every migration applied, dropped when the test ends. Each test gets its own, so tests never
 * see each other's rows and files can run at the same time.
 */
export async function testDatabase(t: TestContext): Promise<TestDatabase> {
  const name = `pushfuse_test_${randomBytes(6).toString('hex')}`;
  await asAdmin(`CREATE DATABASE ${name}`);
  const url = new URL(adminUrl());
  url.pathname = `/${name}`;
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    for (const sql of migrations()) await client.query(sql);
  } finally {
    await client.end();
  }
  const db = createDb(url.toString());
  t.after(async () => {
    await db.$disconnect();
    await asAdmin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  });
  return { db, url: url.toString() };
}

/** The webhook secret every test signs with. */
export const WEBHOOK_SECRET = 'test-webhook-secret-0123456789';

export const testConfig = (over: Partial<Config> = {}): Config => ({
  databaseUrl: 'postgresql://unused',
  publicUrl: AUDIENCE,
  webhookSecret: WEBHOOK_SECRET,
  worker: false,
  host: '127.0.0.1',
  port: 0,
  logLevel: 'silent',
  ...over,
});

/** The app on a database of its own, closed when the test ends. It takes tokens signed with the test key. */
export async function testApp(t: TestContext, over: Partial<Deps> = {}): Promise<{ app: FastifyInstance; db: Db; url: string }> {
  const database = over.db ? { db: over.db, url: '' } : await testDatabase(t);
  const app = await buildApp({ config: testConfig(), tokens: testTokens, ...over, db: database.db });
  t.after(() => app.close());
  return { app, ...database };
}
