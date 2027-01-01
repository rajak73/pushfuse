import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type FailurePolicy, decide, stricter } from '../src/decision.ts';
import type { Gap } from '../src/gate.ts';

const gap = (kind: Gap['kind']): Gap => ({ kind, detail: `${kind}.` });
const BRANCH = { scope: 'branch' as const, reason: 'this would be push 3 to the branch in an hour, and the limit is 2' };
const REPO = { scope: 'repo' as const, reason: 'this repository would reach $60.00 in 24 hours, and the limit is $50.00' };

test('each failure policy stops the build for exactly the gaps it names', () => {
  const stops: Record<FailurePolicy, Gap['kind'][]> = {
    open: [],
    auto: ['rate-limited', 'forbidden'],
    closed: ['rate-limited', 'forbidden', 'unavailable', 'incomplete'],
  };
  for (const [policy, kinds] of Object.entries(stops) as [FailurePolicy, Gap['kind'][]][]) {
    for (const kind of ['rate-limited', 'forbidden', 'unavailable', 'incomplete'] as const) {
      const d = decide({ gap: gap(kind), canOverride: false }, policy);
      assert.equal(d.verdict, kinds.includes(kind) ? 'block' : 'warn', `${policy} ${kind}`);
      assert.equal(d.code, kind);
    }
  }
});

test('a limit passed on part of the history blocks under every policy, gaps or not', () => {
  for (const policy of ['open', 'auto', 'closed'] as const) {
    const d = decide({ over: REPO, gap: gap('unavailable'), canOverride: true }, policy);
    assert.deepEqual([d.verdict, d.code], ['block', 'over-limit']);
  }
});

test('only a branch limit on a pull request can wait for approval', () => {
  assert.equal(decide({ over: BRANCH, canOverride: true }, 'auto').verdict, 'require-approval');
  assert.equal(decide({ over: BRANCH, canOverride: false }, 'auto').verdict, 'block');
  assert.equal(decide({ over: REPO, canOverride: true }, 'auto').verdict, 'block');
  const refused = decide({ over: BRANCH, canOverride: true, override: { granted: false, note: 'It needs write access.' } }, 'auto');
  assert.match(refused.message, /limit is 2\. It needs write access\.$/);
});

test('a granted override allows, and a proven total is the only plain allow', () => {
  const lifted = decide({ canOverride: true, lifted: BRANCH, override: { granted: true, note: '@lead added it.' } }, 'auto');
  assert.deepEqual([lifted.verdict, lifted.code], ['allow', 'override']);
  assert.deepEqual(decide({ canOverride: false }, 'closed'), { verdict: 'allow', code: 'within-limits', message: 'Fuse holds.' });
  // A gap still counts after an override: the history behind it was not read in full.
  assert.equal(decide({ canOverride: true, lifted: BRANCH, override: { granted: true, note: '' }, gap: gap('incomplete') }, 'closed').verdict, 'block');
});

test('a gap with a retry time says when to run the job again', () => {
  const d = decide({ gap: { kind: 'rate-limited', detail: 'Used up.', retryAt: Date.UTC(2027, 0, 2, 14, 5) }, canOverride: false }, 'auto');
  assert.match(d.message, /Re-run this job after 14:05 UTC\.$/);
});

test('the stricter of two policies is the one that stops more', () => {
  assert.equal(stricter('open', 'auto'), 'auto');
  assert.equal(stricter('closed', 'auto'), 'closed');
  assert.equal(stricter('auto', 'auto'), 'auto');
  assert.equal(stricter('open', 'open'), 'open');
});
