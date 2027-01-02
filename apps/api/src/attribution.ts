import { RUN_EVIDENCE, type SentEvidence } from '@pushfuse/core/api';
import { type Attribution, type Evidence, attributeEvidence, evidenceFor, parseEvidence } from '@pushfuse/core/attribution';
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

/** Keep the run attempt's attribution. The first one kept stays: a run attempt is counted for one agent. */
export async function keepAttribution(tx: Tx, { orgId, repositoryId, run }: Asker, a: Attribution): Promise<void> {
  await tx.runAttribution.createMany({
    data: [{ orgId, repositoryId, githubRunId: run.runId, runAttempt: run.runAttempt, agent: a.agent, confidence: a.confidence, evidence: a.evidence as object[] }],
    skipDuplicates: true,
  });
}
