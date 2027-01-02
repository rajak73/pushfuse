import { settleRun } from '../budgets/settle.ts';
import type { Tx } from '../db.ts';
import { recordJobCost } from '../ledger.ts';
import { knownInstallation, setRemoved, syncInstallation, upsertOrg, upsertRepository } from '../tenants.ts';
import {
  PayloadError,
  type RepositoryInfo,
  installation,
  installationId,
  job as readJob,
  payloadObject,
  repositories,
  repository,
  run as readRun,
} from './payloads.ts';

type Fields = Record<string, unknown>;

/**
 * Apply one webhook, which reached the server at `receivedAt`. Every handler can run twice on the same payload and
 * leave the same rows, because a delivery whose transaction failed is processed again. Events the App does not act
 * on, such as ping, change nothing.
 */
export async function handle(tx: Tx, event: string, payload: unknown, receivedAt: Date): Promise<void> {
  const p = payloadObject(payload);
  if (event === 'installation') await onInstallation(tx, p, receivedAt);
  else if (event === 'installation_repositories') await onInstallationRepositories(tx, p, receivedAt);
  else if (event === 'workflow_run') await onWorkflowRun(tx, p);
  else if (event === 'workflow_job') await onWorkflowJob(tx, p);
}

async function onInstallation(tx: Tx, p: Fields, at: Date): Promise<void> {
  const info = installation(p.installation, 'installation');
  const orgId = await upsertOrg(tx, info.account);
  if (p.action === 'deleted') {
    const id = await syncInstallation(tx, orgId, info, at, at);
    await setRemoved(tx, { installationId: id, removedAt: null }, at, at);
    return;
  }
  // created, suspend, unsuspend and new_permissions_accepted all carry the installation as it now is.
  const id = await syncInstallation(tx, orgId, info, null, at);
  for (const repo of repositories(p.repositories, 'repositories')) await seen(tx, orgId, id, repo, at);
}

async function onInstallationRepositories(tx: Tx, p: Fields, at: Date): Promise<void> {
  const info = installation(p.installation, 'installation');
  const orgId = await upsertOrg(tx, info.account);
  const id = await syncInstallation(tx, orgId, info, null, at);
  for (const repo of repositories(p.repositories_added, 'repositories_added')) await seen(tx, orgId, id, repo, at);
  // GitHub lists none here when the installation goes from all repositories to selected ones. The server keeps those
  // until it can ask GitHub which the App can still see.
  const removed = repositories(p.repositories_removed, 'repositories_removed').map((repo) => repo.id);
  if (removed.length) await setRemoved(tx, { orgId, githubRepoId: { in: removed }, removedAt: null }, at, at);
}

/** A repository an installation webhook says the App can see. */
async function seen(tx: Tx, orgId: string, installationId: string, repo: RepositoryInfo, at: Date): Promise<void> {
  const id = await upsertRepository(tx, orgId, installationId, repo);
  await setRemoved(tx, { id }, null, at);
}

/** The account, installation and repository a workflow webhook belongs to. */
async function tenantOf(tx: Tx, p: Fields): Promise<{ orgId: string; repositoryId: string; publicRepo: boolean }> {
  const repo = repository(p.repository, 'repository');
  if (!repo.owner) throw new PayloadError('repository.owner should be an object');
  const orgId = await upsertOrg(tx, repo.owner);
  const installationRow = await knownInstallation(tx, orgId, installationId(p));
  const repositoryId = await upsertRepository(tx, orgId, installationRow, repo);
  return { orgId, repositoryId, publicRepo: !repo.private };
}

async function onWorkflowRun(tx: Tx, p: Fields): Promise<void> {
  const { orgId, repositoryId } = await tenantOf(tx, p);
  const r = readRun(p.workflow_run);
  // A delivery older than the stored row changes nothing, so a late "in_progress" cannot undo "completed".
  await tx.$executeRaw`
    INSERT INTO workflow_run (org_id, repository_id, github_run_id, run_attempt, workflow_path, event, head_branch, head_repository,
      head_sha, actor, triggering_actor, status, conclusion, started_at, github_updated_at)
    VALUES (${orgId}::uuid, ${repositoryId}::uuid, ${r.id}, ${r.attempt}, ${r.workflowPath}, ${r.event}, ${r.headBranch}, ${r.headRepository},
      ${r.headSha}, ${r.actor}, ${r.triggeringActor}, ${r.status}, ${r.conclusion}, ${r.startedAt}, ${r.updatedAt})
    ON CONFLICT (github_run_id, run_attempt) DO UPDATE SET
      status = EXCLUDED.status, conclusion = EXCLUDED.conclusion, started_at = COALESCE(EXCLUDED.started_at, workflow_run.started_at),
      actor = EXCLUDED.actor, triggering_actor = EXCLUDED.triggering_actor, github_updated_at = EXCLUDED.github_updated_at, updated_at = now()
    WHERE workflow_run.github_updated_at <= EXCLUDED.github_updated_at`;
  // The run is over, so what it held gives way to what its jobs were measured to cost.
  if (r.status === 'completed') await settleRun(tx, repositoryId, r.id, r.attempt, 'run');
}

async function onWorkflowJob(tx: Tx, p: Fields): Promise<void> {
  const tenant = await tenantOf(tx, p);
  const j = readJob(p.workflow_job);
  // A delivery from an earlier stage changes nothing, so a late "in_progress" cannot undo "completed". The stages are
  // queued or waiting, then in_progress, then completed.
  await tx.$executeRaw`
    INSERT INTO job (org_id, repository_id, github_job_id, github_run_id, run_attempt, name, labels, runner_group, status, conclusion,
      started_at, completed_at)
    VALUES (${tenant.orgId}::uuid, ${tenant.repositoryId}::uuid, ${j.id}, ${j.runId}, ${j.runAttempt}, ${j.name}, ${j.labels}, ${j.runnerGroup},
      ${j.status}, ${j.conclusion}, ${j.startedAt}::timestamptz, ${j.completedAt}::timestamptz)
    ON CONFLICT (github_job_id) DO UPDATE SET
      name = EXCLUDED.name, labels = EXCLUDED.labels, runner_group = EXCLUDED.runner_group, status = EXCLUDED.status,
      conclusion = EXCLUDED.conclusion, started_at = COALESCE(EXCLUDED.started_at, job.started_at),
      completed_at = COALESCE(EXCLUDED.completed_at, job.completed_at), updated_at = now()
    WHERE (CASE job.status WHEN 'completed' THEN 2 WHEN 'in_progress' THEN 1 ELSE 0 END)
       <= (CASE EXCLUDED.status WHEN 'completed' THEN 2 WHEN 'in_progress' THEN 1 ELSE 0 END)`;
  if (j.status !== 'completed') return;
  if (j.completedAt === null) throw new PayloadError('workflow_job.completed_at should be a date and time');
  await recordJobCost(tx, { ...tenant, job: { ...j, completedAt: j.completedAt } });
  // A job whose webhook comes after its run's adds to what the run was settled at.
  await settleRun(tx, tenant.repositoryId, j.runId, j.runAttempt, 'job');
}
