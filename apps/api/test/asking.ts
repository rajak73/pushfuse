/** Asking the server for decisions as the action does, against a test app with the App installed. */
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { type DecisionResponse, type SentEvidence, parseDecisionResponse } from '@pushfuse/core/api';
import type { FastifyInstance } from 'fastify';
import { type NewBudget, addBudget } from '../src/budgets/admin.ts';
import type { Db } from '../src/db.ts';
import { installed } from './github.ts';
import { testApp } from './helpers.ts';
import { type RunClaims, runToken } from './oidc.ts';

/** Decisions are made at this time, so that no test crosses into another window. */
export const NOW = new Date('2027-01-02T10:30:00Z');

export async function setup(t: TestContext, db?: Db) {
  const s = await testApp(t, { now: () => NOW, ...(db ? { db } : {}) });
  if (!db) await installed(s.app, s.db);
  return s;
}

export interface Ask {
  key?: string;
  estimate?: number;
  token?: string;
  /** Sent as the action sends it, with no estimate when there is none. */
  evidence?: SentEvidence[];
}

/** Ask as the action does: the run's token, one key per run attempt, and the estimate if there is one. */
export async function ask(app: FastifyInstance, run: RunClaims = {}, { key, estimate, token, evidence }: Ask = {}) {
  return app.inject({
    method: 'POST',
    url: '/v1/decisions',
    headers: { authorization: `Bearer ${token ?? (await runToken(run))}`, 'idempotency-key': key ?? `gha-${run.runId ?? 7001}-${run.attempt ?? 1}` },
    payload: { ...(estimate === undefined ? {} : { estimateUsdMicros: estimate }), ...(evidence === undefined ? {} : { evidence }) },
  });
}

/**
 * Make a request until the server is not too busy to answer it, as a run does: a test that sends many at once on a
 * loaded machine can find every connection busy for longer than the server waits for one.
 */
export async function untilAnswered<T extends { statusCode: number; headers: Record<string, unknown> }>(request: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    const res = await request();
    if (res.statusCode !== 503 || res.headers['retry-after'] === undefined || tries === 10) return res;
    await sleep(Number(res.headers['retry-after']) * 1000);
  }
}

/** The answer, checked against the contract the action parses it with. */
export async function decision(app: FastifyInstance, run: RunClaims = {}, options: Ask = {}): Promise<DecisionResponse> {
  const res = await untilAnswered(() => ask(app, run, options));
  assert.equal(res.statusCode, 200, res.body);
  return parseDecisionResponse(res.json());
}

/** A budget of acme, by default one that blocks acme/app each day. */
export const budget = (db: Db, spec: Partial<NewBudget>) =>
  addBudget(db, { account: 'acme', scope: 'repository', repository: 'acme/app', period: 'day', onExceed: 'block', ...spec });
