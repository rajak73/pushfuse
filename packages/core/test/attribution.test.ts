import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Attribution,
  type Evidence,
  type Facts,
  PUSH_EVIDENCE,
  UNKNOWN,
  attribute,
  attributeFacts,
  budgetAgents,
  countsFor,
  describe,
  evidenceFor,
  evidenceKinds,
  gather,
  label,
  parseAgentId,
  parseAttribution,
  phrase,
} from '../src/attribution.ts';

// Each case below is what a real pull request and its runs showed on GitHub. Names and addresses of people are made up.
const PERSON = 'sam@example.com';
const PERSON_NOREPLY = '123+sam-example@users.noreply.github.com';
const COPILOT_TRAILER = 'Co-authored-by: copilot-swe-agent[bot] <198982749+Copilot@users.noreply.github.com>';
const CLAUDE_TRAILER = 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>';

const kinds = (a: Attribution): string[] => a.evidence.map((e) => `${e.kind}=${e.agent}`);
const roundTrip = (a: Attribution): Attribution | undefined => parseAttribution(JSON.parse(JSON.stringify(a)));

test('a pull request run of the Copilot coding agent is confirmed by its actor, whoever approved it', () => {
  const a = attributeFacts({
    actor: 'Copilot',
    triggeringActor: 'sam-example',
    pullRequestAuthor: 'Copilot',
    commits: [{ authorEmail: PERSON_NOREPLY, message: `Fix the parser\n\n${COPILOT_TRAILER}` }],
    branch: 'copilot/fix-the-parser',
  });
  assert.equal(label(a), 'copilot, confirmed');
  assert.deepEqual(kinds(a), ['actor=copilot', 'pull-request-author=copilot', 'branch=copilot', 'co-author=copilot']);
  assert.equal(
    describe(a),
    'copilot, confirmed: the run was started by Copilot. Also seen: the pull request was opened by Copilot, the branch is ' +
      'copilot/fix-the-parser, and a commit is co-authored by 198982749+copilot@users.noreply.github.com.',
  );
});

test('a push of the Copilot coding agent is made as the person who asked, so only its trailer and branch show it', () => {
  const a = attributeFacts({ actor: 'sam-example', triggeringActor: 'sam-example', commits: [{ authorEmail: PERSON_NOREPLY, message: `x\n\n${COPILOT_TRAILER}` }], branch: 'copilot/x' });
  assert.equal(label(a), 'copilot, likely');
  assert.deepEqual(kinds(a), ['branch=copilot', 'co-author=copilot']);
});

test('the Claude app is confirmed by its account, and its branch names say nothing', () => {
  const a = attributeFacts({
    actor: 'claude[bot]',
    triggeringActor: 'claude[bot]',
    pullRequestAuthor: 'claude[bot]',
    // claude-code-action pushes with the workflow's token, so the address carries github-actions' id.
    commits: [{ authorEmail: '41898282+claude[bot]@users.noreply.github.com', message: `Fix\n\n${CLAUDE_TRAILER}` }],
    branch: 'issue-3310-alice-exchange',
  });
  assert.equal(label(a), 'claude, confirmed');
  assert.deepEqual(kinds(a), ['actor=claude', 'triggering-actor=claude', 'pull-request-author=claude', 'commit-author=claude', 'co-author=claude']);
});

test('another app that starts a run on an agent\'s pull request is the one confirmed, and the agent is shown as also seen', () => {
  const a = attributeFacts({ actor: 'moho-reviewer[bot]', commits: [{ authorEmail: '209825114+claude[bot]@users.noreply.github.com' }] });
  assert.equal(describe(a), 'moho-reviewer[bot], confirmed: the run was started by moho-reviewer[bot]. Also seen: a commit is authored by 209825114+claude[bot]@users.noreply.github.com.');
});

test('the account that started the run decides over the one that started this attempt, and the author of the pull request is only likely', () => {
  // An app that starts failed runs again does not take them from the agent they are for.
  const rerun = attributeFacts({ actor: 'Copilot', triggeringActor: 'rerun-bot[bot]', pullRequestAuthor: 'Copilot' });
  assert.equal(describe(rerun), 'copilot, confirmed: the run was started by Copilot. Also seen: this attempt was started by rerun-bot[bot] and the pull request was opened by Copilot.');
  assert.equal(label(attributeFacts({ actor: 'sam-example', triggeringActor: 'renovate[bot]' })), 'renovate[bot], confirmed');
  // A person may push to an agent's pull request: GitHub says who opened it, not who pushed.
  assert.equal(label(attributeFacts({ actor: 'sam-example', pullRequestAuthor: 'Copilot' })), 'copilot, likely');
});

test('an app that starts a person\'s run again does not take it from the agent it is for', () => {
  // A workflow that starts failed runs again, with its own token.
  const retried = attributeFacts({ actor: 'sam-example', triggeringActor: 'github-actions[bot]', commits: [{ authorEmail: PERSON, message: `x\n\n${CLAUDE_TRAILER}` }] });
  assert.equal(describe(retried), 'claude, likely: a commit is co-authored by noreply@anthropic.com. Also seen: this attempt was started by github-actions[bot].');
  assert.deepEqual(budgetAgents(retried), ['claude']);
  assert.equal(label(attributeFacts({ actor: 'sam-example', triggeringActor: 'rerun-bot[bot]', branch: 'copilot/fix' })), 'copilot, likely');
  // The agent's own app starting the attempt confirms what the rest shows.
  const own = attributeFacts({ actor: 'sam-example', triggeringActor: 'claude[bot]', commits: [{ message: `x\n\n${CLAUDE_TRAILER}` }] });
  assert.equal(describe(own), 'claude, confirmed: this attempt was started by claude[bot]. Also seen: a commit is co-authored by noreply@anthropic.com.');
  // Evidence for two agents is unknown, whoever started the attempt.
  assert.equal(label(attributeFacts({ actor: 'sam-example', triggeringActor: 'claude[bot]', branch: 'cursor/x', commits: [{ message: `x\n\n${CLAUDE_TRAILER}` }] })), UNKNOWN);
});

test('Devin, Jules, Cursor, OpenCode and the Codex connector are known by their apps', () => {
  for (const [login, id] of [
    ['devin-ai-integration[bot]', 'devin'],
    ['google-labs-jules[bot]', 'jules'],
    ['cursor[bot]', 'cursor'],
    ['opencode-agent[bot]', 'opencode'],
    ['chatgpt-codex-connector[bot]', 'codex'],
    ['gemini-code-assist[bot]', 'gemini'],
    ['COPILOT', 'copilot'],
  ]) {
    assert.equal(label(attributeFacts({ actor: login })), `${id}, confirmed`, login);
  }
  assert.equal(label(attributeFacts({ commits: [{ message: 'x\n\nCo-Authored-By: Devin AI <158243242+devin-ai-integration[bot]@users.noreply.github.com>' }] })), 'devin, likely');
  assert.equal(label(attributeFacts({ commits: [{ authorEmail: 'cursoragent@cursor.com' }] })), 'cursor, likely');
});

test('agents without an account of their own are known by the address in their trailers', () => {
  for (const [identity, id] of [
    ['Codex <noreply@openai.com>', 'codex'],
    ['Amp <amp@ampcode.com>', 'amp'],
    ['aider (openrouter/deepseek/deepseek-v4.1-flash-1214) <aider@aider.chat>', 'aider'],
    ['OpenCode <noreply@opencode.ai>', 'opencode'],
    ['Gemini <gemini-code-assist@google.com>', 'gemini'],
    // Cursor writes its own address whichever model it runs, and Copilot its login in a no-reply address.
    ['Grok Build <cursoragent@cursor.com>', 'cursor'],
    ['Copilot <223556219+Copilot@users.noreply.github.com>', 'copilot'],
  ]) {
    assert.equal(label(attributeFacts({ commits: [{ message: `x\n\nCo-authored-by: ${identity}` }] })), `${id}, likely`, identity);
  }
  // An address that more than one product writes names no agent, and neither does a line that is not a trailer.
  assert.deepEqual(gather({ commits: [{ message: 'x\n\nCo-authored-by: Gemini <noreply@google.com>' }] }), []);
  assert.deepEqual(gather({ commits: [{ message: 'Generated with Claude Code\n\nSigned-off-by: OpenCode <opencode@opencode.ai>' }] }), []);
  assert.deepEqual(gather({ commits: [{ message: 'Co-authored-by: Claude <noreply@anthropic.com>' }] }), [], 'a subject line is no trailer');
  assert.deepEqual(gather({ commits: [{ message: 'x\n\nCo-authored-by:\n\nClaude <noreply@anthropic.com>' }] }), [], 'a trailer is one line');
});

test('the evidence keeps an agent\'s address and never a person\'s name or address', () => {
  const values = (facts: Facts): string[] => gather(facts).map((e) => e.value);
  // A person's name with an agent's address, as when git's user.name is set to whoever started the workflow.
  assert.deepEqual(values({ commits: [{ message: 'x\n\nCo-authored-by: Sam Example <noreply@anthropic.com>' }] }), ['noreply@anthropic.com']);
  assert.deepEqual(values({ commits: [{ authorEmail: '41898282+github-actions[bot]@users.noreply.github.com' }] }), ['41898282+github-actions[bot]@users.noreply.github.com']);
  // One line with two addresses, one of them a person's, names no one.
  assert.deepEqual(values({ commits: [{ message: 'x\n\nCo-authored-by: Sam Example <sam@example.com>, Claude <noreply@anthropic.com>' }] }), []);
  for (const value of ['Sam Example', 'sam@example.com']) assert.deepEqual(values({ env: { PUSHFUSE_AGENT: value } }), ['PUSHFUSE_AGENT'], value);
});

test('any other GitHub App is its own agent, confirmed, and a person is never one', () => {
  assert.equal(label(attributeFacts({ actor: 'dependabot[bot]' })), 'dependabot[bot], confirmed');
  for (const login of ['sam-example', 'claude', 'copilot-swe-agent', 'ghost']) assert.deepEqual(gather({ actor: login }), [], login);
});

test('an agent found by its login has the id that a budget for it is written with', () => {
  // The name Copilot's trailers give it is no account's, but an address or a run may still carry it.
  const copilot = 'copilot-swe-agent[bot]';
  assert.equal(label(attributeFacts({ actor: copilot })), 'copilot, confirmed');
  assert.equal(label(attributeFacts({ commits: [{ authorEmail: `${copilot}@users.noreply.github.com` }] })), 'copilot, likely');
  for (const login of [copilot, 'Copilot', 'claude[bot]', 'Dependabot[bot]', 'renovate[bot]', 'chatgpt-codex-connector[bot]']) {
    const facts = { actor: login, pullRequestAuthor: login, commits: [{ authorEmail: `1+${login}@users.noreply.github.com`, message: `x\n\nCo-authored-by: A <${login}@users.noreply.github.com>` }] };
    for (const e of gather(facts)) assert.equal(e.agent === null ? null : parseAgentId(e.agent), e.agent, `${login}: ${e.kind}`);
    assert.equal(countsFor(parseAgentId(login)!, attributeFacts(facts)), true, login);
  }
});

test('Codex in the cloud opens pull requests as the person, so its branch is all there is', () => {
  const a = attributeFacts({ actor: 'sam-example', pullRequestAuthor: 'sam-example', commits: [{ authorEmail: PERSON }], branch: 'codex/add-cases-809' });
  assert.equal(describe(a), 'codex, likely: the branch is codex/add-cases-809.');
});

test('a push from Claude Code on a laptop shows in its shell and in its trailers', () => {
  const a = attributeFacts({ env: { CLAUDECODE: '1', HOME: '/home/sam' }, commits: [{ authorEmail: PERSON, message: `x\n\n${CLAUDE_TRAILER}` }], branch: 'feature' });
  assert.equal(describe(a), 'claude, likely: the shell has CLAUDECODE set and a commit is co-authored by noreply@anthropic.com.');
});

test('evidence that names two agents, and no account to decide, is unknown, with both shown', () => {
  const a = attributeFacts({ env: { CURSOR_AGENT: '1' }, commits: [{ message: `x\n\n${CLAUDE_TRAILER}` }] });
  assert.equal(a.agent, null);
  assert.equal(a.confidence, 'unknown');
  assert.equal(describe(a), 'unknown: the evidence points to more than one agent: the shell has CURSOR_AGENT set and a commit is co-authored by noreply@anthropic.com.');
});

test('an account decides over what commits and branches say', () => {
  const a = attributeFacts({ actor: 'cursor[bot]', branch: 'claude/fix' });
  assert.equal(describe(a), 'cursor, confirmed: the run was started by cursor[bot]. Also seen: the branch is claude/fix.');
});

test('PUSHFUSE_AGENT names an agent, only says there is one, or says there is none', () => {
  assert.equal(describe(attributeFacts({ env: { PUSHFUSE_AGENT: '1' } })), 'unknown: an agent is at work, but nothing says which: the shell has PUSHFUSE_AGENT set.');
  assert.equal(label(attributeFacts({ env: { PUSHFUSE_AGENT: 'nightly-fixer' } })), 'nightly-fixer, likely');
  assert.equal(label(attributeFacts({ env: { PUSHFUSE_AGENT: 'Claude-Code' } })), 'claude, likely');
  // A known app's login names its agent, so it agrees with the agent's own variable.
  assert.equal(label(attributeFacts({ env: { PUSHFUSE_AGENT: 'claude[bot]', CLAUDECODE: '1' } })), 'claude, likely');
  for (const value of ['true', 'unknown', 'my agent', 'x'.repeat(60), '__proto__']) {
    assert.equal(attributeFacts({ env: { PUSHFUSE_AGENT: value } }).agent, null, value);
  }
  // A name that is also a key of every JavaScript object is a name like any other.
  const constructor = attributeFacts({ env: { PUSHFUSE_AGENT: 'constructor' } });
  assert.equal(label(constructor), 'constructor, likely');
  assert.deepEqual(roundTrip(constructor), constructor);
  for (const value of ['0', 'false', 'No', 'off', '', '   ']) assert.deepEqual(gather({ env: { PUSHFUSE_AGENT: value, CLAUDECODE: value } }), [], JSON.stringify(value));
  // Another variable's value can be the id of a session, so only its name is kept.
  assert.deepEqual(gather({ env: { CODEX_THREAD_ID: 'thr_8d1e' } }).map((e) => e.value), ['CODEX_THREAD_ID']);
  // A name that names no agent is kept as no name at all, and 0 leaves the other variables to count.
  for (const value of ['unknown', 'Agent']) assert.deepEqual(gather({ env: { PUSHFUSE_AGENT: value } }).map((e) => e.value), ['PUSHFUSE_AGENT'], value);
  assert.equal(label(attributeFacts({ env: { PUSHFUSE_AGENT: '0', CLAUDECODE: '1' } })), 'claude, likely');
});

test('variables are looked up by their names, as Windows does, where a name has no case', () => {
  const windows = new Proxy({ claudecode: '1' } as Record<string, string>, { get: (vars, name) => (typeof name === 'string' ? vars[name.toLowerCase()] : undefined) });
  assert.equal(label(attributeFacts({ env: windows })), 'claude, likely');
});

test('nothing that points to an agent is unknown, and says so, never "person"', () => {
  const a = attributeFacts({ actor: 'sam-example', triggeringActor: 'sam-example', pullRequestAuthor: 'sam-example', commits: [{ authorEmail: PERSON, message: `x\n\nCo-authored-by: Sam <${PERSON}>` }], branch: 'main', env: { HOME: '/home/sam' } });
  assert.deepEqual(a, { agent: null, confidence: 'unknown', evidence: [] });
  assert.equal(describe(a), 'unknown: nothing points to an agent.');
  assert.equal(evidenceKinds(a), 'none');
});

test('a branch names an agent only below its folder, and its full ref name is read as the branch', () => {
  assert.equal(evidenceFor('branch', 'Copilot/Fix')?.agent, 'copilot');
  for (const branch of ['copilot', 'copilot/', 'copilotx/fix', 'feature/copilot/fix']) assert.equal(evidenceFor('branch', branch), undefined, branch);
  assert.deepEqual(gather({ branch: 'refs/heads/copilot/x' }).map((e) => e.value), ['copilot/x']);
});

test('each piece of evidence counts once, however many commits carry it', () => {
  const commit = { authorEmail: PERSON, message: `x\n\n${COPILOT_TRAILER}` };
  const again = { ...commit, message: `y\r\n\r\n${COPILOT_TRAILER.replace('Copilot@', 'COPILOT@')}\r\n` };
  assert.equal(gather({ commits: [commit, commit, again] }).length, 1);
});

test('no value can read as more than one clause, change the terminal, or show as other text', () => {
  // A space, a colour, a new line, text turned around (a valid branch name, shown as "claude/txt.exe"), a character
  // that shows as nothing, and half of one.
  for (const branch of ['copilot/a b', 'copilot/\u001b[31mx', 'copilot/a\nb', 'claude/\u202Eexe.txt', 'claude/a\u200Bb', 'claude/\uD83D']) {
    assert.equal(evidenceFor('branch', branch), undefined, JSON.stringify(branch));
  }
  const a = attributeFacts({ branch: 'claude/a,b', env: { CLAUDECODE: '1' }, commits: [{ message: `x\n\n${CLAUDE_TRAILER}` }] });
  assert.equal(describe(a), 'claude, likely: the branch is claude/a,b, the shell has CLAUDECODE set, and a commit is co-authored by noreply@anthropic.com.');
});

test('what is written down reads back the same, however long its values, and holds no more than 20 pieces', () => {
  const long = attributeFacts({ branch: `copilot/${'x'.repeat(300)}` });
  assert.equal(label(long), 'copilot, likely');
  assert.equal(long.evidence[0]!.value.length, 200);
  assert.deepEqual(roundTrip(long), long);
  const clash = attributeFacts({ branch: `cursor/${'z'.repeat(200)}`, env: { CLAUDECODE: '1' } });
  assert.equal(label(clash), UNKNOWN);
  assert.deepEqual(roundTrip(clash), clash);
  // A character made of two halves is kept whole or not at all.
  const emoji = attributeFacts({ branch: `copilot/${'x'.repeat(190)}\u{1F600}${'y'.repeat(20)}` });
  assert.equal(emoji.evidence[0]!.value, `copilot/${'x'.repeat(190)}…`);
  assert.deepEqual(roundTrip(emoji), emoji);

  const apps = Array.from({ length: 100 }, (_, i) => ({ message: `x\n\nCo-authored-by: App <${i}+app-${i}[bot]@users.noreply.github.com>` }));
  const many = attributeFacts({ actor: 'Copilot', commits: apps });
  assert.equal(many.evidence.length, 20);
  assert.equal(many.evidence[0]!.kind, 'actor');
  assert.equal(parseAttribution({ evidence: [...many.evidence, ...many.evidence.map((e) => ({ ...e, value: e.value.replace('app-', 'bot-') }))] })?.evidence.length, 20);
});

test('a long line that only starts like a trailer is read in time that grows only with its length', () => {
  const message = `x\n\nCo-authored-by:${' '.repeat(60_000)}x\n${'Co-authored-by: a\n'.repeat(20_000)}`;
  const start = performance.now();
  assert.deepEqual(gather({ commits: [{ message }] }), []);
  const ms = performance.now() - start;
  assert.ok(ms < 1000, `${Math.round(ms)} ms`);
});

test('the 20 pieces kept of more give the answer all of them give, and every known agent they name keeps its budget', () => {
  // Twenty trailers for one agent in the newest commit do not hide the other agent of an older one.
  const copilots = Array.from({ length: 20 }, (_, i) => `Co-authored-by: x <${i + 1}+Copilot@users.noreply.github.com>`).join('\n');
  const hidden = attributeFacts({ actor: 'sam-example', commits: [{ message: `new\n\n${copilots}` }, { message: `old\n\n${CLAUDE_TRAILER}` }] });
  assert.equal(hidden.evidence.length, 20);
  assert.equal(label(hidden), UNKNOWN);
  assert.deepEqual(budgetAgents(hidden), [UNKNOWN, 'copilot', 'claude']);
  // What is kept stays in the order it was found: the newest commit first.
  assert.deepEqual(hidden.evidence.map((e) => e.value), [...Array.from({ length: 19 }, (_, i) => `${i + 1}+copilot@users.noreply.github.com`), 'noreply@anthropic.com']);
  // Nor do the trailers of twenty other apps.
  const apps = Array.from({ length: 30 }, (_, i) => `Co-authored-by: x <${i + 1}+app-${i}[bot]@users.noreply.github.com>`).join('\n');
  assert.ok(budgetAgents(attributeFacts({ commits: [{ message: `new\n\n${apps}` }, { message: `old\n\n${CLAUDE_TRAILER}` }] })).includes('claude'));

  const pool = [
    ...['Copilot', 'claude[bot]', 'sam-example', ...Array.from({ length: 8 }, (_, i) => `app-${i}[bot]`)].flatMap((login) => [
      evidenceFor('actor', login),
      evidenceFor('triggering-actor', login),
      evidenceFor('pull-request-author', login),
    ]),
    ...['noreply@anthropic.com', 'cursoragent@cursor.com', ...Array.from({ length: 40 }, (_, i) => `${i}+app-${i}[bot]@users.noreply.github.com`)].map((email) => evidenceFor('co-author', email)),
    ...['copilot/x', 'claude/y', 'codex/z'].map((branch) => evidenceFor('branch', branch)),
    ...['CLAUDECODE', 'PUSHFUSE_AGENT', 'PUSHFUSE_AGENT=nightly'].map((name) => evidenceFor('environment', name)),
  ].filter((e): e is Evidence => e !== undefined);
  const accounts = pool.filter((e) => e.strength === 'confirmed');
  const others = pool.filter((e) => e.strength === 'likely');
  const next = random(7);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  for (let i = 0; i < 1000; i++) {
    const list = Array.from({ length: 21 + Math.floor(next() * 50) }, () => (next() < 0.05 ? pick(accounts) : pick(others)));
    const all = attribute(list);
    const kept = parseAttribution({ evidence: list })!;
    assert.ok(kept.evidence.length <= 20);
    assert.deepEqual([kept.agent, kept.confidence], [all.agent, all.confidence], describe(all));
    const budgets = budgetAgents(kept);
    for (const agent of budgetAgents(all)) if (agent === UNKNOWN || ['copilot', 'claude', 'cursor', 'codex'].includes(agent)) assert.ok(budgets.includes(agent), `${agent}: ${describe(all)}`);
  }
});

test('the agents whose budgets count a run', () => {
  assert.deepEqual(budgetAgents(attributeFacts({ actor: 'Copilot' })), ['copilot']);
  assert.deepEqual(budgetAgents(attributeFacts({ env: { PUSHFUSE_AGENT: '1' } })), [UNKNOWN]);
  assert.deepEqual(budgetAgents(attributeFacts({})), []);
  // Evidence for a second agent does not take a run out of the first one's budget.
  const dodge = attributeFacts({ env: { CLAUDECODE: '1', PUSHFUSE_AGENT: 'x' } });
  assert.deepEqual(budgetAgents(dodge), [UNKNOWN, 'claude', 'x']);
  assert.equal(countsFor('claude', dodge), true);
  assert.equal(countsFor('copilot', attributeFacts({ branch: 'copilot/x' })), true);
  assert.equal(countsFor('claude', attributeFacts({ branch: 'copilot/x' })), false);
  assert.equal(countsFor(UNKNOWN, attributeFacts({})), false);
  // A budget written with the login that GitHub shows counts the runs of that app.
  assert.equal(countsFor(parseAgentId('claude[bot]')!, attributeFacts({ actor: 'claude[bot]' })), true);
});

test('ids a person may give', () => {
  assert.equal(parseAgentId(' Copilot '), 'copilot');
  assert.equal(parseAgentId('Dependabot[bot]'), 'dependabot[bot]');
  assert.equal(parseAgentId('claude[bot]'), 'claude');
  assert.equal(parseAgentId('claude-code'), 'claude');
  // The name Copilot's trailers give it.
  assert.equal(parseAgentId('copilot-swe-agent[bot]'), 'copilot');
  assert.equal(parseAgentId('agent'), UNKNOWN);
  assert.equal(parseAgentId('Unknown'), UNKNOWN);
  assert.equal(parseAgentId('constructor'), 'constructor');
  for (const bad of ['', 'two words', '-x', 'x'.repeat(40), 'a[bot]x', '1', 'true', '0', 'off', '__proto__']) assert.equal(parseAgentId(bad), undefined, bad);
});

test('an attribution read back is worked out again from its evidence', () => {
  const a = attributeFacts({ actor: 'Copilot', branch: 'copilot/x' });
  assert.deepEqual(roundTrip(a), a);
  // What the record says about itself does not count, and neither does an agent that a value does not show.
  assert.deepEqual(parseAttribution({ ...a, agent: 'claude', confidence: 'confirmed' }), a);
  const forged = { agent: 'copilot', confidence: 'likely', evidence: [{ kind: 'branch', value: 'main', agent: 'copilot', strength: 'confirmed' }] };
  assert.deepEqual(parseAttribution(forged), { agent: null, confidence: 'unknown', evidence: [] });
  const raised = { evidence: [{ kind: 'branch', value: 'copilot/x', agent: 'copilot', strength: 'confirmed' }] };
  assert.equal(parseAttribution(raised)?.confidence, 'likely');
  for (const bad of [null, 'copilot', {}, { evidence: 'x' }]) assert.equal(parseAttribution(bad), undefined);
  assert.equal(parseAttribution({ evidence: [{ kind: 'guess', value: 'x' }, { kind: 'branch', value: ' ' }] })?.evidence.length, 0);
  // A push shows no account, so a ledger line that claims one is not read.
  assert.deepEqual(parseAttribution({ evidence: [{ kind: 'actor', value: 'Copilot' }] }, PUSH_EVIDENCE), { agent: null, confidence: 'unknown', evidence: [] });
  // A variable reads back only as gather writes it.
  for (const value of ['CLAUDECODE=Sam <sam@example.com>', 'CODEX_CI=1', 'PUSHFUSE_AGENT=Claude', 'PUSHFUSE_AGENT=1', 'PUSHFUSE_AGENT=unknown', 'PUSHFUSE_AGENT=', 'HOME']) {
    assert.equal(evidenceFor('environment', value), undefined, value);
  }
});

/** xorshift32, seeded, so a failure can be run again. */
function random(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 2 ** 32;
  };
}

test('every answer shows all of its evidence, names an agent only as the rules say, reads back the same, and keeps people out', () => {
  const logins = ['Copilot', 'claude[bot]', 'dependabot[bot]', 'sam-example', 'cursor[bot]', null];
  const emails = [PERSON, PERSON_NOREPLY, 'noreply@anthropic.com', 'cursoragent@cursor.com', '198982749+Copilot@users.noreply.github.com'];
  const trailers = [
    'Sam Example <sam@example.com>',
    'Claude <noreply@anthropic.com>',
    'Sam Example <noreply@anthropic.com>',
    'sam-example <41898282+github-actions[bot]@users.noreply.github.com>',
    'Sam Example <sam@example.com>, Claude <noreply@anthropic.com>',
    'copilot-swe-agent[bot] <198982749+Copilot@users.noreply.github.com>',
  ];
  const branches = ['main', 'copilot/a', 'claude/b', 'codex/c', 'feature/d', `cursor/${'e'.repeat(250)}`, null];
  const envs = [{}, { CLAUDECODE: '1' }, { CURSOR_AGENT: '1' }, { PUSHFUSE_AGENT: '1' }, { PUSHFUSE_AGENT: 'nightly' }, { PUSHFUSE_AGENT: 'Sam Example' }, { HOME: '/home/sam' }];
  const next = random(42);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  for (let i = 0; i < 2000; i++) {
    const facts: Facts = {
      actor: pick(logins),
      triggeringActor: pick(logins),
      pullRequestAuthor: pick(logins),
      commits: Array.from({ length: Math.floor(next() * 3) }, () => ({ authorEmail: pick(emails), message: `m\n\nCo-authored-by: ${pick(trailers)}` })),
      branch: pick(branches),
      env: pick(envs),
    };
    const a = attributeFacts(facts);
    const text = describe(a);
    for (const e of a.evidence) assert.ok(text.includes(phrase(e)), `${text} lacks ${phrase(e)}`);
    assert.ok(!/person|sam|example/i.test(text), text);
    assert.equal(a.confidence === 'unknown', a.agent === null);
    // The rules, as docs/agents.md gives them.
    const named = (group: (e: Evidence) => boolean): string[] => [...new Set(a.evidence.filter(group).flatMap((e) => (e.agent === null ? [] : [e.agent])))];
    const actor = named((e) => e.kind === 'actor');
    const likely = named((e) => e.strength === 'likely');
    const attempt = named((e) => e.kind === 'triggering-actor');
    const expected =
      actor.length > 0
        ? actor.length === 1 ? [actor[0], 'confirmed'] : [null, 'unknown']
        : likely.length > 1
          ? [null, 'unknown']
          : likely.length === 1
            ? [likely[0], attempt.length === 1 && attempt[0] === likely[0] ? 'confirmed' : 'likely']
            : attempt.length === 1 ? [attempt[0], 'confirmed'] : [null, 'unknown'];
    assert.deepEqual([a.agent, a.confidence], expected, text);
    if (a.agent === null) {
      assert.ok(text.startsWith(`${UNKNOWN}: `), text);
      for (const e of a.evidence) if (e.agent !== null) assert.ok(countsFor(e.agent, a), text);
    }
    assert.deepEqual(attribute(a.evidence), a);
    assert.deepEqual(roundTrip(a), a);
  }
});
