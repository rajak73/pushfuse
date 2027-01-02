import type { Verdict } from '@pushfuse/core/api';
import type { Gap, Override } from './gate.ts';
import { clock } from './github.ts';
import type { Passed } from './limits.ts';

/**
 * What the action does when GitHub cannot give it the whole picture.
 * auto: stop when the check itself cannot run, because the rate limit is used up or the token lacks a permission,
 *   and go on with a warning when GitHub is failing or the history is incomplete. Rate limits start again within
 *   the hour, and a permission is fixed once, so neither keeps builds stopped for long. An outage can last.
 * open: always go on with a warning. closed: always stop.
 */
export const FAILURE_POLICIES = ['open', 'auto', 'closed'] as const;
export type FailurePolicy = (typeof FAILURE_POLICIES)[number];
export const DEFAULT_FAILURE_POLICY: FailurePolicy = 'auto';

/** budget-warning: the run passes a PushFuse server budget that only warns. */
export type Code = 'within-limits' | 'over-limit' | 'override' | 'budget-warning' | Gap['kind'] | 'settings';

export interface Decision {
  verdict: Verdict;
  code: Code;
  /** One or two sentences for the people reading the log. */
  message: string;
}

const STOPS: Record<FailurePolicy, readonly Gap['kind'][]> = {
  open: [],
  auto: ['rate-limited', 'forbidden'],
  closed: ['rate-limited', 'forbidden', 'unavailable', 'incomplete'],
};

/** The policy that stops in more cases. Each one stops in every case the one before it does. */
export const stricter = (a: FailurePolicy, b: FailurePolicy): FailurePolicy =>
  FAILURE_POLICIES.indexOf(a) >= FAILURE_POLICIES.indexOf(b) ? a : b;

/** From the least strict to the most. A block cannot be lifted by a label, so it is stricter than approval. */
const STRICTNESS: readonly Verdict[] = ['allow', 'warn', 'require-approval', 'block'];

/** The decision that stops more of the two. When they are as strict, the first, which is the action's own. */
export const stricterDecision = (a: Decision, b: Decision): Decision =>
  STRICTNESS.indexOf(b.verdict) > STRICTNESS.indexOf(a.verdict) ? b : a;

export interface Facts {
  /** The limit that was passed and not lifted. */
  over?: Passed;
  /** The answer, when someone was asked to lift a branch limit. */
  override?: Override;
  /** The branch limit that the override lifted. */
  lifted?: Passed;
  /** A pull request with an override label configured, so a person can lift its branch limits. */
  canOverride: boolean;
  /** What kept the check from proving the push is under budget. */
  gap?: Gap;
}

/**
 * Turn what the check found into what the action does. A limit passed on part of the history is passed for
 * certain, so it blocks whatever the policy. Only a proven total lets a push through without a warning.
 */
export function decide(facts: Facts, policy: FailurePolicy): Decision {
  const { over, override, lifted, gap } = facts;
  if (over) {
    if (over.scope === 'branch' && facts.canOverride) {
      const how = override?.note ?? 'Someone with write access can add the override label and re-run this job.';
      return { verdict: 'require-approval', code: 'over-limit', message: `Stopped because ${over.reason}. ${how}` };
    }
    return { verdict: 'block', code: 'over-limit', message: `Stopped because ${over.reason}.` };
  }
  if (gap) {
    const what = /[.!?]$/.test(gap.detail) ? gap.detail : `${gap.detail}.`;
    if (STOPS[policy].includes(gap.kind)) {
      const retry = gap.retryAt === undefined ? '' : ` Re-run this job after ${clock(gap.retryAt)}.`;
      return { verdict: 'block', code: gap.kind, message: `${what} With failure-policy ${policy}, the build stops until it can be checked.${retry}` };
    }
    return { verdict: 'warn', code: gap.kind, message: `${what} With failure-policy ${policy}, the build goes on without a full check.` };
  }
  if (override?.granted && lifted) return { verdict: 'allow', code: 'override', message: `Let through although ${lifted.reason}: ${override.note}` };
  return { verdict: 'allow', code: 'within-limits', message: 'Fuse holds.' };
}
