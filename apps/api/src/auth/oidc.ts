import { type JWTPayload, type JWTVerifyGetKey, createRemoteJWKSet, errors, jwtVerify } from 'jose';

export const GITHUB_ACTIONS_ISSUER = 'https://token.actions.githubusercontent.com';

/** The run that asks, as its GitHub Actions OIDC token describes it. Nothing here comes from the request body. */
export interface RunIdentity {
  repositoryId: bigint;
  /** owner/name */
  repository: string;
  ownerId: bigint;
  owner: string;
  runId: bigint;
  runAttempt: number;
  /**
   * The commit the run checks out. For a pull request it is not the commit that was pushed: a pull_request run gets
   * the merge commit GitHub makes for it, and a pull_request_target run the latest commit of the default branch.
   */
  sha: string;
  ref: string;
  /** The pull request's head branch, or the branch that was pushed. Null for a tag. */
  branch: string | null;
  /** The run is for a pull request: a pull_request or pull_request_target run, or one on its merge branch, such as a review's. */
  pullRequest: boolean;
  event: string;
  actor: string;
  /** The top-level workflow, as .github/workflows/ci.yml. */
  workflowPath: string;
}

/** Checks a token and says who it is for. Tests pass their own, with their own keys. */
export type TokenVerifier = (token: string) => Promise<RunIdentity>;

/** The token is missing, forged, expired or made for another server. */
export class TokenError extends Error {}

/** GitHub's signing keys could not be fetched, so no token can be checked for now. The caller may try again. */
export class KeysUnavailableError extends Error {}

export interface TokenOptions {
  /** The audience the action asks GitHub for: this server's origin. */
  audience: string;
  issuer?: string;
  /** GitHub's published keys unless given, fetched when needed and cached. */
  keys?: JWTVerifyGetKey;
}

export function githubActionsTokens({ audience, issuer = GITHUB_ACTIONS_ISSUER, keys }: TokenOptions): TokenVerifier {
  const keySet = keys ?? createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks`), { timeoutDuration: 5000 });
  return async (token) => {
    let payload: JWTPayload;
    try {
      // GitHub signs with RS256. Accepting no other algorithm rules out the alg-confusion attacks.
      ({ payload } = await jwtVerify(token, keySet, { issuer, audience, algorithms: ['RS256'], clockTolerance: 30 }));
    } catch (error) {
      throw refusal(error, audience);
    }
    return identity(payload);
  };
}

function refusal(error: unknown, audience: string): Error {
  const keysFailed =
    !(error instanceof errors.JOSEError) || error instanceof errors.JWKSTimeout || error instanceof errors.JWKSInvalid || error.code === errors.JOSEError.code;
  if (keysFailed) return new KeysUnavailableError("GitHub's OIDC signing keys could not be fetched.", { cause: error });
  if (error instanceof errors.JWTExpired) return new TokenError('The OIDC token has expired.');
  if (error instanceof errors.JWTClaimValidationFailed && error.claim === 'aud') return new TokenError(`The OIDC token is for another audience. Ask GitHub for one with the audience ${audience}.`);
  if (error instanceof errors.JWTClaimValidationFailed && error.claim === 'iss') return new TokenError('The OIDC token was not issued by GitHub Actions.');
  return new TokenError('The OIDC token is not valid.');
}

function claim(payload: JWTPayload, name: string): string {
  const value = payload[name];
  if (typeof value !== 'string' || value === '') throw new TokenError(`The OIDC token has no ${name} claim.`);
  return value;
}

function numeric(payload: JWTPayload, name: string): bigint {
  const value = claim(payload, name);
  if (!/^[1-9]\d{0,18}$/.test(value)) throw new TokenError(`The OIDC token's ${name} claim is not a GitHub id.`);
  return BigInt(value);
}

const PULL_REQUEST_EVENTS = new Set(['pull_request', 'pull_request_target']);

function identity(payload: JWTPayload): RunIdentity {
  const repository = claim(payload, 'repository');
  const ref = claim(payload, 'ref');
  const event = claim(payload, 'event_name');
  // workflow_ref is "owner/name/.github/workflows/ci.yml@refs/heads/main".
  const workflowRef = claim(payload, 'workflow_ref');
  if (!workflowRef.startsWith(`${repository}/`)) throw new TokenError("The OIDC token's workflow_ref is not in its repository.");
  const headRef = typeof payload.head_ref === 'string' && payload.head_ref !== '' ? payload.head_ref : null;
  const pushed = payload.ref_type === 'branch' && ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : null;
  const attempt = Number(claim(payload, 'run_attempt'));
  if (!Number.isSafeInteger(attempt) || attempt < 1) throw new TokenError("The OIDC token's run_attempt claim is not a whole number.");
  return {
    repositoryId: numeric(payload, 'repository_id'),
    repository,
    ownerId: numeric(payload, 'repository_owner_id'),
    owner: claim(payload, 'repository_owner'),
    runId: numeric(payload, 'run_id'),
    runAttempt: attempt,
    sha: claim(payload, 'sha'),
    ref,
    branch: PULL_REQUEST_EVENTS.has(event) && headRef ? headRef : pushed,
    pullRequest: PULL_REQUEST_EVENTS.has(event) || ref.startsWith('refs/pull/'),
    event,
    actor: claim(payload, 'actor'),
    workflowPath: workflowRef.slice(repository.length + 1).split('@')[0]!,
  };
}
