import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ContractError,
  type DecisionResponse,
  audienceFor,
  parseDecisionRequest,
  parseDecisionResponse,
  parseProblem,
  releasePath,
} from '../src/api.ts';
import { fromMicros, toMicros, usd } from '../src/money.ts';

const rejected = (message: string) => (e: unknown): boolean => e instanceof ContractError && e.message === message;

const answer: DecisionResponse = {
  id: 'dec_1',
  verdict: 'allow',
  rule: null,
  explanation: 'Every budget holds.',
  reservation: { id: 'res_1', usdMicros: 120_000, expiresAt: '2027-01-02T06:00:00.000Z' },
  budgets: [
    {
      id: 'bud_1',
      scope: 'branch',
      period: 'hour',
      onExceed: 'block',
      windowStart: '2027-01-02T00:00:00.000Z',
      usedUsdMicros: 120_000,
      limitUsdMicros: null,
      pushes: 3,
      limitPushes: 20,
    },
  ],
};

test('a decision reads back as it was written, without fields this version does not know', () => {
  assert.deepEqual(parseDecisionResponse(JSON.parse(JSON.stringify(answer))), answer);
  const newer = { ...answer, policyVersion: 7, budgets: [{ ...answer.budgets[0], agent: 'codex' }] };
  assert.deepEqual(parseDecisionResponse(newer), answer, 'only an agent budget names an agent');
  const agents = { ...answer, budgets: [{ ...answer.budgets[0], scope: 'agent', agent: 'codex' }, { ...answer.budgets[0], scope: 'agent', agent: 'dependabot[bot]' }] };
  assert.deepEqual(parseDecisionResponse(agents), agents);
  assert.deepEqual(parseDecisionResponse({ ...answer, reservation: null, rule: 'budget:bud_1', verdict: 'block' }).reservation, null);
});

test('a decision of the wrong shape names the field', () => {
  const wrong = (body: unknown, message: string): void => assert.throws(() => parseDecisionResponse(body), rejected(message));
  wrong('<html>', 'the answer should be an object');
  wrong([], 'the answer should be an object');
  wrong({ ...answer, verdict: 'maybe' }, 'verdict should be "allow", "warn", "block" or "require-approval"');
  wrong({ ...answer, id: '' }, 'id should be a string that is not empty');
  wrong({ ...answer, budgets: undefined }, 'budgets should be a list');
  wrong({ ...answer, reservation: { ...answer.reservation, usdMicros: 1.5 } }, 'reservation.usdMicros should be a whole number, 0 or more');
  wrong({ ...answer, reservation: { ...answer.reservation, expiresAt: 'soon' } }, 'reservation.expiresAt should be a date and time');
  wrong({ ...answer, budgets: [{ ...answer.budgets[0], scope: 'team' }] }, 'budgets[0].scope should be "org", "repository", "branch" or "agent"');
  for (const agent of [undefined, 'Codex', 'claude[bot]', '', 'codex**', 'a b', 7]) {
    wrong({ ...answer, budgets: [{ ...answer.budgets[0], scope: 'agent', agent }] }, "budgets[0].agent should be an agent's id");
  }
  wrong({ ...answer, budgets: [{ ...answer.budgets[0], pushes: -1 }] }, 'budgets[0].pushes should be a whole number, 0 or more');
  wrong({ ...answer, budgets: [{ ...answer.budgets[0], limitPushes: '20' }] }, 'budgets[0].limitPushes should be a whole number, 0 or more');
});

test('a decision request carries only a whole, non-negative estimate', () => {
  assert.deepEqual(parseDecisionRequest(undefined), {});
  assert.deepEqual(parseDecisionRequest({}), {});
  assert.deepEqual(parseDecisionRequest({ estimateUsdMicros: 0, repository: 'other/repo' }), { estimateUsdMicros: 0 });
  assert.deepEqual(parseDecisionRequest({ estimateUsdMicros: 30_000 }), { estimateUsdMicros: 30_000 });
  for (const estimate of [-1, 0.5, '30000', Number.MAX_SAFE_INTEGER + 1, null]) {
    assert.throws(() => parseDecisionRequest({ estimateUsdMicros: estimate }), rejected('estimateUsdMicros should be a whole number, 0 or more'));
  }
  assert.throws(() => parseDecisionRequest('estimate'), rejected('the body should be an object'));
});

test('a decision request carries at most 20 pieces of evidence, and only of the kinds the server takes from a run', () => {
  const pieces = [
    { kind: 'co-author', value: 'noreply@anthropic.com' },
    { kind: 'actor', value: 'Copilot' },
    { kind: 'pull-request-author', value: 'Copilot', agent: 'claude', strength: 'confirmed' },
    { kind: 'commit-author', value: 'sam@example.com' },
    { kind: 'what-a-newer-action-sends', value: 'x' },
  ];
  // The server works out what each piece shows, and finds the person's address shows nothing.
  assert.deepEqual(parseDecisionRequest({ evidence: pieces }), {
    evidence: [
      { kind: 'co-author', value: 'noreply@anthropic.com' },
      { kind: 'pull-request-author', value: 'Copilot' },
      { kind: 'commit-author', value: 'sam@example.com' },
    ],
  });
  assert.deepEqual(parseDecisionRequest({ evidence: [] }), { evidence: [] });
  assert.deepEqual(parseDecisionRequest({ estimateUsdMicros: 5, evidence: Array(20).fill(pieces[0]) }).evidence?.length, 20);
  const wrong = (evidence: unknown, message: string): void => assert.throws(() => parseDecisionRequest({ evidence }), rejected(message));
  wrong('co-author', 'evidence should be a list of at most 20');
  wrong(Array(21).fill(pieces[0]), 'evidence should be a list of at most 20');
  wrong([null], 'evidence[0] should be an object');
  wrong([{ kind: 'co-author' }], 'evidence[0].value should be a string that is not empty');
  wrong([pieces[0], { kind: '', value: 'x' }], 'evidence[1].kind should be a string that is not empty');
});

test("a decision's attribution is worked out again from its evidence, and left out when the server does not say", () => {
  const claude = { kind: 'actor', value: 'claude[bot]', agent: 'claude', strength: 'confirmed' };
  assert.deepEqual(parseDecisionResponse({ ...answer, attribution: { agent: 'claude', confidence: 'confirmed', evidence: [claude] } }).attribution, {
    agent: 'claude',
    confidence: 'confirmed',
    evidence: [claude],
  });
  assert.equal('attribution' in parseDecisionResponse(answer), false);
  // A server cannot say more than its evidence shows: a person's account names no agent.
  const claimed = { agent: 'claude', confidence: 'confirmed', evidence: [{ kind: 'actor', value: 'sam-example', agent: 'claude', strength: 'confirmed' }] };
  assert.deepEqual(parseDecisionResponse({ ...answer, attribution: claimed }).attribution, { agent: null, confidence: 'unknown', evidence: [] });
  for (const attribution of [null, 'claude', { agent: 'claude' }]) {
    assert.throws(() => parseDecisionResponse({ ...answer, attribution }), rejected('attribution should be an object with a list of evidence'));
  }
});

test('a problem is read only when it has the fields RFC 9457 names', () => {
  assert.deepEqual(parseProblem({ type: 'about:blank', title: 'Forbidden', status: 403, detail: 'Not installed.', extra: 1 }), {
    type: 'about:blank',
    title: 'Forbidden',
    status: 403,
    detail: 'Not installed.',
  });
  assert.deepEqual(parseProblem({ type: 'about:blank', title: 'Bad Gateway', status: 502 }), { type: 'about:blank', title: 'Bad Gateway', status: 502 });
  assert.equal(parseProblem({ message: 'Not Found' }), undefined);
  assert.equal(parseProblem('Bad Gateway'), undefined);
  assert.equal(parseProblem(null), undefined);
});

test('the OIDC audience is the server origin, so a token for one server is no good at another', () => {
  assert.equal(audienceFor('https://pushfuse.example.com/'), 'https://pushfuse.example.com');
  assert.equal(audienceFor('https://pushfuse.example.com:8443/some/path?x=1'), 'https://pushfuse.example.com:8443');
  assert.notEqual(audienceFor('https://a.example.com'), audienceFor('https://b.example.com'));
  assert.equal(releasePath('res/1'), '/v1/reservations/res%2F1/release');
});

test('micro-dollars add up exactly where dollars do not', () => {
  assert.equal(toMicros(0.006), 6000);
  assert.equal(toMicros(0.1) + toMicros(0.2), toMicros(0.3));
  assert.notEqual(0.1 + 0.2, 0.3);
  assert.equal(fromMicros(1_234_500_000), 1234.5);
  assert.equal(usd(fromMicros(1_234_500_000)), '$1,234.50');
  assert.equal(usd(fromMicros(1)), '<$0.01');
});
