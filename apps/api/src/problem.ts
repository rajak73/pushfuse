import type { Problem } from '@pushfuse/core/api';
import type { FastifyError, FastifyInstance, FastifyReply } from 'fastify';
import { isBusy } from './db.ts';

/** How soon a busy server may be asked again. */
export const BUSY_RETRY_SECONDS = 1;

/** An error a client can act on. It reaches the client as application/problem+json (RFC 9457). */
export class HttpProblem extends Error {
  readonly status: number;
  readonly title: string;
  readonly type: string;

  constructor(status: number, title: string, detail: string, type = 'about:blank') {
    super(detail);
    this.status = status;
    this.title = title;
    this.type = type;
  }
}

export const sendProblem = (reply: FastifyReply, problem: Problem): FastifyReply =>
  reply.code(problem.status).type('application/problem+json').send(problem);

/**
 * Every error leaves as a problem. One the server did not mean to throw is logged in full, and the client is told
 * only that something failed, so no stack trace, query or secret leaves the server. A server too busy to start a
 * transaction in time says so with 503, as it kept nothing and the same request can be made again.
 */
export function useProblems(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof HttpProblem) return sendProblem(reply, { type: error.type, title: error.title, status: error.status, detail: error.message });
    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) return sendProblem(reply, { type: 'about:blank', title: title(status), status, detail: error.message });
    if (isBusy(error)) {
      request.log.warn({ err: error }, 'no transaction in time');
      reply.header('retry-after', String(BUSY_RETRY_SECONDS));
      return sendProblem(reply, { type: 'about:blank', title: 'Service Unavailable', status: 503, detail: 'The server is too busy to answer now. Ask again.' });
    }
    request.log.error({ err: error }, 'request failed');
    return sendProblem(reply, { type: 'about:blank', title: 'Internal Server Error', status: 500, detail: 'The server failed. The error was logged.' });
  });
  app.setNotFoundHandler((request, reply) =>
    sendProblem(reply, { type: 'about:blank', title: 'Not Found', status: 404, detail: `There is no ${request.method} ${request.url.replace(/\?.*/, '')}.` }),
  );
}

const TITLES: Record<number, string> = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 409: 'Conflict', 413: 'Content Too Large', 415: 'Unsupported Media Type', 422: 'Unprocessable Content', 429: 'Too Many Requests' };
const title = (status: number): string => TITLES[status] ?? 'Bad Request';
