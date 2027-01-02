import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Services } from '../app.ts';
import { HttpProblem } from '../problem.ts';
import { signedByGitHub } from '../webhooks/signature.ts';

/** GitHub sends at most 25 MB in one webhook. */
const WEBHOOK_BODY_LIMIT = 25 * 1024 * 1024;

/** Postgres cannot keep U+0000 in JSONB, and no field the server reads needs it. */
const withoutNul = (_key: string, value: unknown): unknown => (typeof value === 'string' ? value.replaceAll('\0', '') : value);

/** The body as an object, or undefined when it is not JSON or not an object. */
function jsonObject(body: Buffer): Record<string, unknown> | undefined {
  let value: unknown;
  try {
    value = JSON.parse(body.toString('utf8'), body.includes('\\u0000') ? withoutNul : undefined);
  } catch {
    return undefined;
  }
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

const header = (request: FastifyRequest, name: string): string | undefined => {
  const value = request.headers[name];
  return typeof value === 'string' && value !== '' ? value : undefined;
};

/**
 * POST /v1/webhooks/github. The signature is checked on the raw bytes before anything reads them, the delivery is
 * stored once by its id, and GitHub gets 202 at once. The worker does the rest.
 */
export async function webhooks(app: FastifyInstance, { config, db }: Services): Promise<void> {
  // Keep the body as bytes, because GitHub signs the bytes. This parser applies to this plugin's routes only.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: WEBHOOK_BODY_LIMIT }, (_request, body, done) => done(null, body));

  app.post('/v1/webhooks/github', { bodyLimit: WEBHOOK_BODY_LIMIT }, async (request, reply) => {
    // A request with no body at all has none to parse, and its signature is checked against zero bytes.
    const body = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
    if (!signedByGitHub(config.webhookSecret, body, header(request, 'x-hub-signature-256'))) {
      throw new HttpProblem(401, 'Unauthorized', 'X-Hub-Signature-256 is missing or does not match the body and the webhook secret.');
    }
    const event = header(request, 'x-github-event');
    const deliveryId = header(request, 'x-github-delivery');
    if (!event || !deliveryId) throw new HttpProblem(400, 'Bad Request', 'A GitHub webhook has X-GitHub-Event and X-GitHub-Delivery headers.');

    const fields = jsonObject(body);
    if (!fields) throw new HttpProblem(400, 'Bad Request', 'The body is not a JSON object.');
    const installationId = (fields.installation as { id?: unknown } | null | undefined)?.id;
    const { count } = await db.webhookDelivery.createMany({
      data: {
        deliveryId,
        event,
        action: typeof fields.action === 'string' ? fields.action : null,
        githubInstallationId: Number.isSafeInteger(installationId) ? BigInt(installationId as number) : null,
        payload: fields as object,
      },
      skipDuplicates: true,
    });
    return reply.code(202).send({ delivery: deliveryId, duplicate: count === 0 });
  });
}
