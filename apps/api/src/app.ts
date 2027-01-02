import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { useProblems } from './problem.ts';
import { health } from './routes/health.ts';
import { webhooks } from './routes/webhooks.ts';

/** What the server needs from outside. Tests pass their own. */
export interface Deps {
  config: Config;
  db: Db;
  logger?: FastifyServerOptions['logger'];
}

/** Headers that carry credentials. They never reach a log line, whatever logs the request. */
export const REDACTED = ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-hub-signature-256"]', 'req.headers["x-hub-signature"]'];

export async function buildApp(deps: Deps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: 64 * 1024, return503OnClosing: true });
  useProblems(app);
  await app.register(health);
  await app.register(webhooks, deps);
  return app;
}
