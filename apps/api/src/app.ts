import { audienceFor } from '@pushfuse/core/api';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { type TokenVerifier, githubActionsTokens } from './auth/oidc.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { useProblems } from './problem.ts';
import { decisions } from './routes/decisions.ts';
import { health } from './routes/health.ts';
import { webhooks } from './routes/webhooks.ts';

/** What the server needs from outside. Tests pass their own. */
export interface Deps {
  config: Config;
  db: Db;
  logger?: FastifyServerOptions['logger'];
  /** Checks the action's OIDC tokens. GitHub's keys and this server's audience unless given. */
  tokens?: TokenVerifier;
  /** The time decisions are made at. */
  now?: () => Date;
}

/** Deps with every default filled in, as the routes get them. */
export type Services = Required<Pick<Deps, 'config' | 'db' | 'tokens' | 'now'>>;

/** Headers that carry credentials. They never reach a log line, whatever logs the request. */
export const REDACTED = ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-hub-signature-256"]', 'req.headers["x-hub-signature"]'];

export async function buildApp(deps: Deps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: 64 * 1024, return503OnClosing: true });
  useProblems(app);
  const services: Services = {
    config: deps.config,
    db: deps.db,
    tokens: deps.tokens ?? githubActionsTokens({ audience: audienceFor(deps.config.publicUrl) }),
    now: deps.now ?? (() => new Date()),
  };
  await app.register(health);
  await app.register(webhooks, services);
  await app.register(decisions, services);
  return app;
}
