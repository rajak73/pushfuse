import type { FastifyInstance } from 'fastify';

/** Liveness only. It does not ask the database, so an outage there does not make the host restart every server. */
export async function health(app: FastifyInstance): Promise<void> {
  app.get('/v1/health', async () => ({ status: 'ok' }));
}
