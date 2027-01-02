/**
 * Webhook payloads shaped like the ones GitHub sends, trimmed to the fields the server reads and a few it does
 * not, and a way to deliver them signed.
 */
import { createHmac, randomUUID } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Db } from '../src/db.ts';
import { drain } from '../src/webhooks/worker.ts';
import { WEBHOOK_SECRET } from './helpers.ts';

export const sign = (body: string | Buffer, secret = WEBHOOK_SECRET): string => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

export interface Delivery {
  /** X-GitHub-Delivery. A new one for every call unless given. */
  id?: string;
  secret?: string;
}

/** POST one webhook to the app, signed the way GitHub signs it. */
export function deliver(app: FastifyInstance, event: string, payload: object, { id = randomUUID(), secret }: Delivery = {}): Promise<LightMyRequestResponse> {
  const body = JSON.stringify(payload);
  return app.inject({
    method: 'POST',
    url: '/v1/webhooks/github',
    headers: { 'content-type': 'application/json', 'x-github-event': event, 'x-github-delivery': id, 'x-hub-signature-256': sign(body, secret) },
    payload: body,
  });
}

export const ACME = { login: 'acme', id: 501, node_id: 'O_acme', type: 'Organization', site_admin: false };
export const SENDER = { login: 'octocat', id: 1, node_id: 'U_octocat', type: 'User', site_admin: false };
export const INSTALLATION_ID = 1001;

export interface Repo {
  id: number;
  name: string;
  private: boolean;
}

export const APP: Repo = { id: 9001, name: 'app', private: true };
export const SITE: Repo = { id: 9002, name: 'site', private: false };
export const DOCS: Repo = { id: 9003, name: 'docs', private: true };

/** A repository as the installation webhooks list it: no owner, no default branch. */
const listed = (repo: Repo) => ({ id: repo.id, node_id: `R_${repo.name}`, name: repo.name, full_name: `acme/${repo.name}`, private: repo.private });

/** A repository as the workflow webhooks carry it, whole. */
const whole = (repo: Repo) => ({ ...listed(repo), owner: ACME, html_url: `https://github.com/acme/${repo.name}`, fork: false, default_branch: 'main', visibility: repo.private ? 'private' : 'public' });

const installationObject = (over: { id?: number; suspended_at?: string | null } = {}) => ({
  id: over.id ?? INSTALLATION_ID,
  client_id: 'Iv1.0123456789abcdef',
  account: ACME,
  repository_selection: 'selected',
  app_id: 42,
  app_slug: 'pushfuse',
  target_id: ACME.id,
  target_type: 'Organization',
  permissions: { actions: 'read', metadata: 'read' },
  events: ['workflow_job', 'workflow_run'],
  created_at: '2027-01-02T09:00:00Z',
  updated_at: '2027-01-02T09:00:00Z',
  suspended_at: over.suspended_at ?? null,
});

/** installation: created, deleted, suspend, unsuspend or new_permissions_accepted. */
export const installationEvent = (action: string, repos: Repo[] = [], over: { id?: number; suspended_at?: string | null } = {}) => ({
  action,
  installation: installationObject(over),
  ...(action === 'created' ? { repositories: repos.map(listed) } : {}),
  sender: SENDER,
});

export const installationRepositoriesEvent = (action: 'added' | 'removed', added: Repo[], removed: Repo[]) => ({
  action,
  installation: installationObject(),
  repository_selection: 'selected',
  repositories_added: added.map(listed),
  repositories_removed: removed.map(listed),
  requester: null,
  sender: SENDER,
});

export interface RunFields {
  id?: number;
  attempt?: number;
  status?: string;
  conclusion?: string | null;
  updatedAt?: string;
  branch?: string;
  /** The commit the run is for. For a pull request, its head, whatever commit the run's OIDC token names. */
  headSha?: string;
  event?: string;
  /** owner/name of the repository the head branch lives in, when it is another one than `repo`, such as a fork. */
  headRepository?: string;
  repo?: Repo;
  /** The logins that started the run and this attempt of it, octocat's by default. */
  actor?: string;
  triggeringActor?: string;
}

export const workflowRunEvent = ({
  id = 7001,
  attempt = 1,
  status = 'completed',
  conclusion = 'success',
  updatedAt = '2027-01-02T10:05:00Z',
  branch = 'main',
  headSha = '0123456789abcdef0123456789abcdef01234567',
  event = 'push',
  headRepository,
  repo = APP,
  actor = SENDER.login,
  triggeringActor = actor,
}: RunFields = {}) => ({
  action: status === 'completed' ? 'completed' : status === 'in_progress' ? 'in_progress' : 'requested',
  workflow_run: {
    id,
    name: 'CI',
    node_id: `WFR_${id}`,
    head_branch: branch,
    head_sha: headSha,
    path: '.github/workflows/ci.yml@refs/heads/main',
    display_title: 'Fix the flaky test',
    run_number: 12,
    event,
    status,
    conclusion,
    workflow_id: 61,
    run_attempt: attempt,
    created_at: '2027-01-02T10:00:00Z',
    updated_at: updatedAt,
    run_started_at: '2027-01-02T10:00:00Z',
    actor: { ...SENDER, login: actor },
    triggering_actor: { ...SENDER, login: triggeringActor },
    head_repository: headRepository
      ? { id: repo.id + 100_000, name: headRepository.split('/')[1], full_name: headRepository }
      : { id: repo.id, name: repo.name, full_name: `acme/${repo.name}` },
  },
  workflow: { id: 61, name: 'CI', path: '.github/workflows/ci.yml', state: 'active' },
  repository: whole(repo),
  organization: { login: ACME.login, id: ACME.id },
  installation: { id: INSTALLATION_ID, node_id: 'MDIzOkludGVncmF0aW9uSW5zdGFsbGF0aW9uMTAwMQ==' },
  sender: SENDER,
});

export interface JobFields {
  id?: number;
  runId?: number;
  attempt?: number;
  status?: string;
  conclusion?: string | null;
  labels?: string[];
  startedAt?: string | null;
  completedAt?: string | null;
  branch?: string;
  repo?: Repo;
}

/** A job that ran for 3 min 10 s by default, which GitHub bills as 4 minutes. */
export const workflowJobEvent = ({
  id = 8001,
  runId = 7001,
  attempt = 1,
  status = 'completed',
  conclusion = status === 'completed' ? 'success' : null,
  labels = ['ubuntu-latest'],
  startedAt = '2027-01-02T10:00:10Z',
  completedAt = status === 'completed' ? '2027-01-02T10:03:20Z' : null,
  branch = 'main',
  repo = APP,
}: JobFields = {}) => ({
  action: status === 'completed' ? 'completed' : status,
  workflow_job: {
    id,
    run_id: runId,
    run_attempt: attempt,
    node_id: `CR_${id}`,
    head_sha: '0123456789abcdef0123456789abcdef01234567',
    head_branch: branch,
    workflow_name: 'CI',
    status,
    conclusion,
    created_at: '2027-01-02T10:00:00Z',
    started_at: startedAt,
    completed_at: completedAt,
    name: 'test',
    steps: [],
    labels,
    runner_id: 3,
    runner_name: 'GitHub Actions 3',
    runner_group_id: 0,
    runner_group_name: 'GitHub Actions',
  },
  repository: whole(repo),
  organization: { login: ACME.login, id: ACME.id },
  installation: { id: INSTALLATION_ID, node_id: 'MDIzOkludGVncmF0aW9uSW5zdGFsbGF0aW9uMTAwMQ==' },
  sender: SENDER,
});

export const BETA = { login: 'beta', id: 502, node_id: 'O_beta', type: 'Organization', site_admin: false };
export const BETA_APP: Repo = { id: 9101, name: 'app', private: true };

/**
 * The App installed on acme with acme/app and acme/site, and on beta with beta/app, as the webhooks tell the
 * server. A run of each default branch is known, so the server knows that the default branch is main.
 */
export async function installed(app: FastifyInstance, db: Db): Promise<void> {
  const beta = installationEvent('created', [], { id: 2001 });
  const betaInstallation = { ...beta, installation: { ...beta.installation, account: BETA, target_id: BETA.id }, repositories: [{ id: BETA_APP.id, node_id: 'R_beta_app', name: 'app', full_name: 'beta/app', private: true }] };
  const events: [string, object][] = [
    ['installation', installationEvent('created', [APP, SITE])],
    ['installation', betaInstallation],
    // Still running, so that they cost nothing in the history of the workflow.
    ['workflow_run', workflowRunEvent({ id: 1, status: 'in_progress', conclusion: null, updatedAt: '2027-01-01T00:00:00Z' })],
    ['workflow_run', workflowRunEvent({ id: 2, repo: SITE, status: 'in_progress', conclusion: null, updatedAt: '2027-01-01T00:00:00Z' })],
  ];
  for (const [event, payload] of events) {
    const res = await deliver(app, event, payload);
    if (res.statusCode !== 202) throw new Error(`${event} was refused: ${res.body}`);
  }
  await drain(db);
  if ((await db.webhookDelivery.count({ where: { status: { not: 'done' } } })) > 0) throw new Error('a setup webhook failed');
}
