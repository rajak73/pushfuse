import { ContractError, DECISIONS_PATH, type DecisionRequest, parseDecisionRequest } from '@pushfuse/core/api';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Services } from '../app.ts';
import { KeysUnavailableError, type RunIdentity, TokenError, type TokenVerifier } from '../auth/oidc.ts';
import { answerFor, decide } from '../budgets/decide.ts';
import { release } from '../budgets/settle.ts';
import { HttpProblem } from '../problem.ts';
import { askerFor } from '../tenants.ts';

/** Printable ASCII without spaces, short enough to index. */
const IDEMPOTENCY_KEY = /^[\x21-\x7e]{1,255}$/;
/** The action's keys, which name the run attempt they are for. */
const ACTION_KEY = /^gha-(\d+)-(\d+)$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The run behind the request, from its OIDC token. */
async function caller(tokens: TokenVerifier, request: FastifyRequest, reply: FastifyReply): Promise<RunIdentity> {
  const token = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
  if (!token) {
    reply.header('www-authenticate', 'Bearer');
    throw new HttpProblem(401, 'Unauthorized', 'Send the run\'s GitHub Actions OIDC token as "Authorization: Bearer <token>". The job needs the permission id-token: write.');
  }
  try {
    return await tokens(token);
  } catch (error) {
    if (error instanceof TokenError) {
      reply.header('www-authenticate', 'Bearer error="invalid_token"');
      throw new HttpProblem(401, 'Unauthorized', error.message);
    }
    if (error instanceof KeysUnavailableError) {
      request.log.warn({ err: error.cause }, 'GitHub OIDC keys unavailable');
      reply.header('retry-after', '30');
      throw new HttpProblem(503, 'Service Unavailable', error.message);
    }
    throw error;
  }
}

function decisionRequest(body: unknown): DecisionRequest {
  try {
    return parseDecisionRequest(body);
  } catch (error) {
    if (error instanceof ContractError) throw new HttpProblem(400, 'Bad Request', `The body does not fit version 1 of the decisions API: ${error.message}.`);
    throw error;
  }
}

/**
 * POST /v1/decisions and POST /v1/reservations/{id}/release. The caller is the run whose OIDC token it sends,
 * and the token alone says which repository, branch and commit the decision is for. The token is checked before
 * the body is read, so a request without one costs the server nothing more.
 */
export async function decisions(app: FastifyInstance, { db, tokens, now }: Services): Promise<void> {
  const runs = new WeakMap<FastifyRequest, RunIdentity>();
  app.addHook('onRequest', async (request, reply) => {
    runs.set(request, await caller(tokens, request, reply));
  });
  const runOf = (request: FastifyRequest): RunIdentity => runs.get(request)!;

  app.post(DECISIONS_PATH, async (request, reply) => {
    const run = runOf(request);
    const key = request.headers['idempotency-key'];
    if (typeof key !== 'string' || !IDEMPOTENCY_KEY.test(key)) {
      throw new HttpProblem(400, 'Bad Request', 'Send an Idempotency-Key header, the same for every ask of one run attempt, such as gha-<run id>-<run attempt>.');
    }
    // A run that took the key of a run yet to ask would get that run refused, so a key may name only its own run.
    const [, runId, attempt] = ACTION_KEY.exec(key) ?? [];
    if (runId !== undefined && (runId !== String(run.runId) || attempt !== String(run.runAttempt))) {
      throw new HttpProblem(422, 'Unprocessable Content', `This Idempotency-Key names run ${runId}, attempt ${attempt}, and this run is ${run.runId}, attempt ${run.runAttempt}.`);
    }
    const body = decisionRequest(request.body);
    const asker = await askerFor(db, run);
    const { response, replayed } = await decide(db, asker, { key, estimateUsdMicros: body.estimateUsdMicros, evidence: body.evidence, now: now() });
    if (replayed) reply.header('idempotent-replayed', 'true');
    return answerFor(response, body.evidence !== undefined);
  });

  app.post<{ Params: { id: string } }>('/v1/reservations/:id/release', async (request) => {
    const run = runOf(request);
    const id = request.params.id.toLowerCase();
    if (!UUID.test(id)) throw new HttpProblem(404, 'Not Found', 'This run holds no such reservation.');
    const asker = await askerFor(db, run);
    await release(db, id, { repositoryId: asker.repositoryId, runId: run.runId, runAttempt: run.runAttempt });
    return { id, status: 'released' };
  });
}
