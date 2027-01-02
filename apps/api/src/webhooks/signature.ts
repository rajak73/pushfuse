import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * True when X-Hub-Signature-256 is GitHub's HMAC-SHA256 of these exact bytes with the App's webhook secret.
 * The comparison takes the same time however much of the signature matches.
 */
export function signedByGitHub(secret: string, body: Buffer, header: string | undefined): boolean {
  if (!header?.startsWith('sha256=')) return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
