import { RUN_EVIDENCE, type SentEvidence } from '@pushfuse/core/api';
import { type Attribution, type Evidence, attributeEvidence, evidenceFor, parseAttribution, parseEvidence } from '@pushfuse/core/attribution';
import type { Asker } from './budgets/decide.ts';
import type { Tx } from './db.ts';

/**
 * Which agent a run that asks is for. The accounts and the branch come from GitHub alone: the account that started
 * the run, and the branch, from the run's OIDC token, and the account that started this attempt from the
 * workflow_run webhook once it is in. On a first attempt the two accounts are one. Of what the request sends, only
 * the kinds of RUN_EVIDENCE count, and each piece is worked out again, so a run cannot name an account or claim an
 * agent that its evidence does not show.
 */
export async function attributeRun(tx: Tx, { repositoryId, run }: Asker, sent: readonly SentEvidence[]): Promise<Attribution> {
  const stored = await tx.workflowRun.findUnique({
    where: { githubRunId_runAttempt: { githubRunId: run.runId, runAttempt: run.runAttempt } },
    select: { repositoryId: true, triggeringActor: true },
  });
  const startedThisAttempt = run.runAttempt === 1 ? run.actor : stored?.repositoryId === repositoryId ? stored.triggeringActor : null;
  const from = (kinds: readonly string[]): (Evidence | undefined)[] => sent.filter((e) => kinds.includes(e.kind)).map((e) => parseEvidence(e, RUN_EVIDENCE));
  // In the order the action gathers them, so that both keep the same pieces when there are too many.
  return attributeEvidence([
    evidenceFor('actor', run.actor),
    startedThisAttempt ? evidenceFor('triggering-actor', startedThisAttempt) : undefined,
    ...from(['pull-request-author']),
    run.branch === null ? undefined : evidenceFor('branch', run.branch),
    ...from(['commit-author', 'co-author']),
  ]);
}

/** A run attempt, as the server's rows name it. */
export interface RunAttempt {
  orgId: string;
  repositoryId: string;
  runId: bigint;
  runAttempt: number;
}

/** Keep the run attempt's attribution. The first one kept stays: a run attempt is counted for one agent. */
export async function keepAttribution(tx: Tx, { orgId, repositoryId, runId, runAttempt }: RunAttempt, a: Attribution): Promise<void> {
  await tx.runAttribution.createMany({
    data: [{ orgId, repositoryId, githubRunId: runId, runAttempt, agent: a.agent, confidence: a.confidence, evidence: a.evidence as object[] }],
    skipDuplicates: true,
  });
}

/** What the workflow_run webhook told the server of a run attempt's accounts and branch. */
export interface StoredAccounts {
  actor: string | null;
  triggeringActor: string | null;
  headBranch: string | null;
}

/**
 * Which agent a run attempt that finished holding nothing is for. One that asked, as one that a budget stopped, is
 * counted for the agent it was counted for then. One that never asked is counted for the agent that the accounts and
 * the branch of its webhook show, and by what the run sent when an earlier attempt asked, since a re-run is of the
 * same pull request and commits; and that answer is kept.
 */
export async function attributeFinished(tx: Tx, at: RunAttempt, stored: StoredAccounts): Promise<Attribution> {
  const run = { repositoryId: at.repositoryId, githubRunId: at.runId };
  const kept = await tx.runAttribution.findUnique({
    where: { repositoryId_githubRunId_runAttempt: { ...run, runAttempt: at.runAttempt } },
    select: { evidence: true },
  });
  const counted = kept ? parseAttribution(kept) : undefined;
  if (counted) return counted;
  const before = await tx.runAttribution.findFirst({
    where: { ...run, runAttempt: { lt: at.runAttempt } },
    orderBy: { runAttempt: 'desc' },
    select: { evidence: true },
  });
  const sent = (before ? (parseAttribution(before)?.evidence ?? []) : []).filter((e) => RUN_EVIDENCE.includes(e.kind));
  const from = (kinds: readonly string[]): Evidence[] => sent.filter((e) => kinds.includes(e.kind));
  // In the order attributeRun takes them, so that both keep the same pieces when there are too many.
  const found = attributeEvidence([
    stored.actor === null ? undefined : evidenceFor('actor', stored.actor),
    stored.triggeringActor === null ? undefined : evidenceFor('triggering-actor', stored.triggeringActor),
    ...from(['pull-request-author']),
    stored.headBranch === null ? undefined : evidenceFor('branch', stored.headBranch),
    ...from(['commit-author', 'co-author']),
  ]);
  await keepAttribution(tx, at, found);
  return found;
}
