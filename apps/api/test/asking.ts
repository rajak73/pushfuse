/** Asking the server for decisions as the action does, against a test app with the App installed. */
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { type DecisionResponse, parseDecisionResponse } from '@pushfuse/core/api';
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
}

/** Ask as the action does: the run's token, one key per run attempt, and the estimate if there is one. */
export async function ask(app: FastifyInstance, run: RunClaims = {}, { key, estimate, token }: Ask = {}) {
  return app.inject({
    method: 'POST',
    url: '/v1/decisions',
    headers: { authorization: `Bearer ${token ?? (await runToken(run))}`, 'idempotency-key': key ?? `gha-${run.runId ?? 7001}-${run.attempt ?? 1}` },
    payload: estimate === undefined ? {} : { estimateUsdMicros: estimate },
  });
}

/** The answer, checked against the contract the action parses it with. */
export async function decision(app: FastifyInstance, run: RunClaims = {}, options: Ask = {}): Promise<DecisionResponse> {
  const res = await ask(app, run, options);
  assert.equal(res.statusCode, 200, res.body);
  return parseDecisionResponse(res.json());
}

/** A budget of acme, by default one that blocks acme/app each day. */
export const budget = (db: Db, spec: Partial<NewBudget>) =>
  addBudget(db, { account: 'acme', scope: 'repository', repository: 'acme/app', period: 'day', onExceed: 'block', ...spec });
