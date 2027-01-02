/**
 * GitHub Actions OIDC tokens for tests: the same claims GitHub puts in one, signed with a key of the tests' own,
 * which the server is given in place of GitHub's published keys.
 */
import { randomUUID } from 'node:crypto';
import { type CryptoKey, SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { GITHUB_ACTIONS_ISSUER, githubActionsTokens } from '../src/auth/oidc.ts';

export const AUDIENCE = 'https://pushfuse.test';

const { publicKey, privateKey } = await generateKeyPair('RS256');
/** The test key, published as GitHub publishes its own. */
export const testKeys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' }] });

/** Checks tokens the way the server checks GitHub's, against the test key. */
export const testTokens = githubActionsTokens({ audience: AUDIENCE, keys: testKeys });

export const SHA = '0123456789abcdef0123456789abcdef01234567';

export interface RunClaims {
  /** owner/name */
  repository?: string;
  repositoryId?: number;
  owner?: string;
  ownerId?: number;
  runId?: number;
  attempt?: number;
  branch?: string;
  sha?: string;
  event?: string;
  /** For pull_request events: the head branch. */
  headRef?: string;
  workflow?: string;
  /** The login that started the run. */
  actor?: string;
}

export interface Signing {
  key?: CryptoKey;
  audience?: string;
  issuer?: string;
  /** Seconds from now; negative for a token that has expired. */
  expiresIn?: number;
  claims?: Record<string, unknown>;
}

/** A token for one job of a run, by default a push to main in acme/app. */
export async function runToken(run: RunClaims = {}, signing: Signing = {}): Promise<string> {
  const { repository = 'acme/app', repositoryId = 9001, owner = 'acme', ownerId = 501, runId = 7001, attempt = 1, branch = 'main', sha = SHA, event = 'push', headRef, workflow = 'ci.yml', actor = 'octocat' } = run;
  const pullRequest = event === 'pull_request' || event === 'pull_request_target';
  // As GitHub makes them: a pull_request run is for the merge branch, and its sha is the merge commit; a
  // pull_request_target run is for the default branch, and its sha is that branch's latest commit.
  const ref = event === 'pull_request' ? 'refs/pull/7/merge' : event === 'pull_request_target' ? 'refs/heads/main' : `refs/heads/${branch}`;
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    jti: randomUUID(),
    sub: `repo:${repository}:ref:${ref}`,
    ref,
    sha,
    repository,
    repository_owner: owner,
    repository_owner_id: String(ownerId),
    run_id: String(runId),
    run_number: '12',
    run_attempt: String(attempt),
    repository_visibility: 'private',
    repository_id: String(repositoryId),
    actor_id: '1',
    actor,
    workflow: 'CI',
    head_ref: pullRequest ? (headRef ?? branch) : '',
    base_ref: pullRequest ? 'main' : '',
    event_name: event,
    ref_protected: 'false',
    ref_type: 'branch',
    workflow_ref: `${repository}/.github/workflows/${workflow}@${ref}`,
    workflow_sha: sha,
    job_workflow_ref: `${repository}/.github/workflows/${workflow}@${ref}`,
    job_workflow_sha: sha,
    runner_environment: 'github-hosted',
    ...signing.claims,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key', typ: 'JWT' })
    .setIssuer(signing.issuer ?? GITHUB_ACTIONS_ISSUER)
    .setAudience(signing.audience ?? AUDIENCE)
    .setIssuedAt(now - 5)
    .setNotBefore(now - 5)
    .setExpirationTime(now + (signing.expiresIn ?? 300))
    .sign(signing.key ?? privateKey);
}
