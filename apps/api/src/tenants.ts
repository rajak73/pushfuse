import type { RunIdentity } from './auth/oidc.ts';
import type { Asker } from './budgets/decide.ts';
import type { Db, Tx } from './db.ts';
import { HttpProblem } from './problem.ts';
import type { Account, InstallationInfo, RepositoryInfo } from './webhooks/payloads.ts';

/** The account's row, made the first time the server hears of it. A renamed account keeps its row. */
export async function upsertOrg(tx: Tx, account: Account): Promise<string> {
  const kind = account.organization ? 'org' : 'user';
  const { id } = await tx.org.upsert({
    where: { githubAccountId: account.id },
    create: { githubAccountId: account.id, login: account.login, kind },
    update: { login: account.login, kind },
    select: { id: true },
  });
  return id;
}

/** The installation as an installation webhook describes it. */
export async function syncInstallation(tx: Tx, orgId: string, info: InstallationInfo, removedAt: Date | null): Promise<string> {
  const fields = { orgId, permissions: info.permissions, suspendedAt: info.suspendedAt, removedAt };
  const { id } = await tx.installation.upsert({
    where: { githubInstallationId: info.id },
    create: { githubInstallationId: info.id, ...fields },
    update: fields,
    select: { id: true },
  });
  return id;
}

/**
 * The installation a workflow webhook names. Its row is made when the installation webhook never arrived, and
 * nothing else about it changes, so a late workflow webhook cannot bring back an uninstalled App.
 */
export async function knownInstallation(tx: Tx, orgId: string, githubInstallationId: bigint): Promise<string> {
  const { id } = await tx.installation.upsert({
    where: { githubInstallationId },
    create: { githubInstallationId, orgId },
    update: {},
    select: { id: true },
  });
  return id;
}

/**
 * The repository's row. `restore` is for the installation webhooks, which say that the App can see it now. Workflow
 * webhooks never restore a repository that was taken out of the installation.
 */
export async function upsertRepository(tx: Tx, orgId: string, installationId: string, repo: RepositoryInfo, restore: boolean): Promise<string> {
  const fields = {
    orgId,
    installationId,
    fullName: repo.fullName,
    private: repo.private,
    ...(repo.defaultBranch === undefined ? {} : { defaultBranch: repo.defaultBranch }),
  };
  const { id } = await tx.repository.upsert({
    where: { githubRepoId: repo.id },
    create: { githubRepoId: repo.id, ...fields },
    update: restore ? { ...fields, removedAt: null } : fields,
    select: { id: true },
  });
  return id;
}

/**
 * The repository a run's token names, if the App is installed on it and active. The token's owner has to be the
 * account the server knows the repository under, so a repository that moved to another account is not let in on
 * its old account's budgets.
 */
export async function askerFor(db: Db, run: RunIdentity): Promise<Asker> {
  const repo = await db.repository.findUnique({
    where: { githubRepoId: run.repositoryId },
    select: { id: true, orgId: true, defaultBranch: true, removedAt: true, org: { select: { githubAccountId: true } }, installation: { select: { suspendedAt: true, removedAt: true } } },
  });
  if (!repo || repo.org.githubAccountId !== run.ownerId || repo.removedAt || !repo.installation || repo.installation.removedAt) {
    throw new HttpProblem(403, 'Forbidden', `The PushFuse App is not installed on ${run.repository}, or GitHub has not told this server yet.`);
  }
  if (repo.installation.suspendedAt) throw new HttpProblem(403, 'Forbidden', `The PushFuse App is suspended on ${run.owner}.`);
  return { orgId: repo.orgId, repositoryId: repo.id, defaultBranch: repo.defaultBranch, run };
}
