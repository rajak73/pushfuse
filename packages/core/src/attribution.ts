/**
 * Which agent a push or a run is for, and what shows it. An agent is anything that is not a person: a coding agent
 * such as Copilot or Claude, or another GitHub App such as Dependabot.
 *
 * Every answer carries its evidence, and nothing is guessed: when no agent can be named, the answer is unknown.
 * A person is never named either, because a person's account can be driven by an agent, and the evidence never
 * holds a person's name or address: only agents' accounts, agents' addresses, branch names and variable names.
 *
 * The accounts that started a run, and this attempt of it, are confirmed evidence: GitHub names them, and logins
 * that end in [bot] belong to GitHub Apps. Everything else is only likely: the author of the pull request, because
 * whoever may push to its branch starts runs on it, and the authors and trailers of commits, the branch name and the
 * shell's environment, because whoever commits or pushes writes them. attribute says how the answer is reached.
 */

export type Strength = 'confirmed' | 'likely';
/** How sure the answer is. unknown comes with no agent. */
export type Confidence = Strength | 'unknown';

export const EVIDENCE_KINDS = ['actor', 'triggering-actor', 'pull-request-author', 'commit-author', 'co-author', 'branch', 'environment'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

/** The accounts that started the run and this attempt of it: the only confirmed evidence. */
const ACCOUNTS: readonly EvidenceKind[] = ['actor', 'triggering-actor'];

/** What a push can show before GitHub starts anything: no account. */
export const PUSH_EVIDENCE: readonly EvidenceKind[] = ['commit-author', 'co-author', 'branch', 'environment'];

export interface Evidence {
  kind: EvidenceKind;
  /**
   * What was seen: an agent's login, an agent's commit address, a branch name, or the name of a variable, with the
   * agent's name for PUSHFUSE_AGENT ("PUSHFUSE_AGENT=nightly"). Never blank, and never with white space in it.
   */
  value: string;
  /** The agent it points to, or null when it shows an agent without saying which. */
  agent: string | null;
  strength: Strength;
}

export interface Attribution {
  /** The agent's id, or null when none can be named. */
  agent: string | null;
  /** unknown exactly when `agent` is null. */
  confidence: Confidence;
  /**
   * What was seen, whether it agrees with the answer or not: all of it, or, when there is more than MAX_EVIDENCE,
   * the pieces that give the same answer as all of it would. Empty when nothing points to an agent.
   */
  evidence: Evidence[];
}

interface KnownAgent {
  id: string;
  /** GitHub accounts, compared without case. */
  logins: string[];
  /** Commit e-mail addresses that only this agent writes. */
  emails: string[];
  branchPrefixes: string[];
  /** Environment variables the agent sets in the shells it opens. */
  env: string[];
}

/**
 * The agents pushfuse knows by name. Each entry was checked against GitHub's accounts and against public pull
 * requests, commits and runs; docs/agents.md says how and when. Any other GitHub App is known by its login, and by
 * the no-reply address that holds it. An address that more than one product writes, such as noreply@google.com,
 * names none.
 */
// Keep in step with docs/agents.md.
export const KNOWN_AGENTS: readonly KnownAgent[] = [
  // Copilot's commits and trailers carry its login in a no-reply address, whatever name they give.
  { id: 'copilot', logins: ['Copilot'], emails: [], branchPrefixes: ['copilot/'], env: [] },
  { id: 'claude', logins: ['claude[bot]'], emails: ['noreply@anthropic.com'], branchPrefixes: ['claude/'], env: ['CLAUDECODE'] },
  { id: 'codex', logins: ['chatgpt-codex-connector[bot]'], emails: ['noreply@openai.com'], branchPrefixes: ['codex/'], env: ['CODEX_THREAD_ID', 'CODEX_SANDBOX', 'CODEX_CI'] },
  { id: 'cursor', logins: ['cursor[bot]'], emails: ['cursoragent@cursor.com'], branchPrefixes: ['cursor/'], env: ['CURSOR_AGENT'] },
  { id: 'devin', logins: ['devin-ai-integration[bot]'], emails: [], branchPrefixes: ['devin/'], env: [] },
  { id: 'jules', logins: ['google-labs-jules[bot]'], emails: [], branchPrefixes: [], env: [] },
  { id: 'opencode', logins: ['opencode-agent[bot]'], emails: ['noreply@opencode.ai', 'opencode@opencode.ai'], branchPrefixes: ['opencode/'], env: ['OPENCODE'] },
  { id: 'gemini', logins: ['gemini-code-assist[bot]'], emails: ['gemini-code-assist@google.com'], branchPrefixes: [], env: ['GEMINI_CLI'] },
  { id: 'amp', logins: [], emails: ['amp@ampcode.com'], branchPrefixes: [], env: [] },
  { id: 'aider', logins: [], emails: ['aider@aider.chat'], branchPrefixes: [], env: [] },
];

/**
 * Set it in any other agent's shell: to its name, or to 1 when it has none. Set to 0 it names no agent, and the other
 * variables still count.
 */
export const AGENT_VARIABLE = 'PUSHFUSE_AGENT';

/** The id given to an agent that the evidence cannot name. Budgets can count such runs under it. */
export const UNKNOWN = 'unknown';

/** Lower case letters, digits and . _ - [ ], as GitHub App logins and the ids above are. */
const ID = /^[a-z0-9][a-z0-9._-]{0,38}(\[bot\])?$/;
/** A variable set to one of these says there is an agent, but not which. */
const UNNAMED: ReadonlySet<string> = new Set(['1', 'true', 'yes', 'on']);
/** A variable set to one of these, or to nothing, counts as not set. */
const OFF: ReadonlySet<string> = new Set(['', '0', 'false', 'no', 'off']);

/** The longest value evidence holds. A longer one is shortened, the same way wherever it is read. */
const MAX_VALUE = 200;
/** The most evidence one answer holds. */
export const MAX_EVIDENCE = 20;

const lower = (s: string): string => s.toLowerCase();
const BY_LOGIN = new Map(KNOWN_AGENTS.flatMap((a) => a.logins.map((l) => [lower(l), a.id] as const)));
const BY_EMAIL = new Map(KNOWN_AGENTS.flatMap((a) => a.emails.map((e) => [lower(e), a.id] as const)));
const BY_VARIABLE = new Map(KNOWN_AGENTS.flatMap((a) => a.env.map((v) => [v, a.id] as const)));
const KNOWN_IDS: ReadonlySet<string> = new Set(KNOWN_AGENTS.map((a) => a.id));
/**
 * The variables gather reads, each looked up by its name, so that a shell on Windows, where a variable's name has no
 * case, is read the same as any other.
 */
const VARIABLES: readonly string[] = [...BY_VARIABLE.keys(), AGENT_VARIABLE];
/**
 * Other names of agents: those pushfuse 1.3 and earlier wrote for the agents it found in the environment, and the
 * name Copilot's trailers give it, which is no account's.
 */
const ALIASES: ReadonlyMap<string, string | null> = new Map([
  ['claude-code', 'claude'],
  ['gemini-cli', 'gemini'],
  ['agent', null],
  ['copilot-swe-agent[bot]', 'copilot'],
]);

/**
 * The agent a GitHub login belongs to: a known one, or any GitHub App by its own login, as parseAgentId names it, so
 * that a budget and the runs it counts agree on the id. A person's is none.
 */
export function agentOfLogin(login: string): string | null {
  const l = lower(login.trim());
  return BY_LOGIN.get(l) ?? (l.endsWith('[bot]') && ID.test(l) ? agentOfId(l) : null);
}

/** GitHub's no-reply addresses hold the login: "123+name@users.noreply.github.com" or "name@users.noreply.github.com". */
const NOREPLY = /^(?:\d+\+)?([^@+]+)@users\.noreply\.github\.com$/i;

/** The agent a commit address such as noreply@anthropic.com belongs to, or null for anyone else's. */
export function agentOfAddress(email: string): string | null {
  const address = email.trim();
  const known = BY_EMAIL.get(lower(address));
  if (known) return known;
  const login = NOREPLY.exec(address)?.[1];
  return login ? agentOfLogin(login) : null;
}

export function agentOfBranch(branch: string): string | null {
  const b = lower(branch);
  return KNOWN_AGENTS.find((a) => a.branchPrefixes.some((p) => b.startsWith(p) && b.length > p.length))?.id ?? null;
}

/** The agent an id names: a known agent for another name of it or its login, null for UNKNOWN, or else the id itself. */
function agentOfId(id: string): string | null {
  if (id === UNKNOWN) return null;
  const alias = ALIASES.get(id);
  return alias !== undefined ? alias : (BY_LOGIN.get(id) ?? id);
}

/** The agent a name given in PUSHFUSE_AGENT names, or null when it names none, such as 1 or "unknown". */
const agentOfName = (name: string): string | null => (ID.test(name) && !UNNAMED.has(name) && !OFF.has(name) ? agentOfId(name) : null);

/** "CLAUDECODE", "PUSHFUSE_AGENT" or "PUSHFUSE_AGENT=name", exactly as gather writes them. */
function agentOfVariable(value: string): string | null | undefined {
  if (value === AGENT_VARIABLE) return null;
  const prefix = `${AGENT_VARIABLE}=`;
  if (!value.startsWith(prefix)) return BY_VARIABLE.get(value);
  return agentOfName(value.slice(prefix.length)) ?? undefined;
}

const AGENT_OF: Record<EvidenceKind, (value: string) => string | null | undefined> = {
  actor: agentOfLogin,
  'triggering-actor': agentOfLogin,
  'pull-request-author': agentOfLogin,
  'commit-author': agentOfAddress,
  'co-author': agentOfAddress,
  branch: agentOfBranch,
  environment: agentOfVariable,
};

/**
 * White space, control and format characters, and halves of a character, which no value holds: so no value reads as
 * more than one clause, changes the terminal, or shows as other text, as one with a character that turns text around
 * would.
 */
const UNSAFE = /[\s\p{Cc}\p{Cf}\p{Cs}]/u;

/** A value of at most MAX_VALUE, shortened without cutting a character in two. */
function clip(value: string): string {
  if (value.length <= MAX_VALUE) return value;
  const end = /[\uD800-\uDBFF]/.test(value[MAX_VALUE - 2]!) ? MAX_VALUE - 2 : MAX_VALUE - 1;
  return `${value.slice(0, end)}…`;
}

/**
 * The evidence one fact gives, or undefined when it points to no agent. This is the only place that decides what a
 * fact means, and it gives the same answer for a value it wrote itself, so what is written down reads back the same.
 * It cannot tell who sent a value, though: the server takes accounts from GitHub, never from what an action sends.
 */
export function evidenceFor(kind: EvidenceKind, raw: string): Evidence | undefined {
  const trimmed = kind === 'commit-author' || kind === 'co-author' ? lower(raw.trim()) : raw.trim();
  if (trimmed === '' || UNSAFE.test(trimmed)) return undefined;
  const value = clip(trimmed);
  const agent = AGENT_OF[kind](value);
  // Only a variable shows an agent without naming it. A login, an address or a branch that names none is a person's.
  if (agent === undefined || (agent === null && kind !== 'environment')) return undefined;
  return { kind, value, agent, strength: ACCOUNTS.includes(kind) ? 'confirmed' : 'likely' };
}

/** What a commit says about who wrote it. The author's name is never read, because it can be a person's. */
export interface CommitFacts {
  authorEmail?: string;
  message?: string;
}

/**
 * Everything pushfuse may know about a push or a run. Each surface fills in what it has. Logins are as GitHub's REST
 * API gives them, such as dependabot[bot], and a branch may be given with or without refs/heads/.
 */
export interface Facts {
  actor?: string | null;
  triggeringActor?: string | null;
  pullRequestAuthor?: string | null;
  commits?: readonly CommitFacts[];
  branch?: string | null;
  env?: Readonly<Record<string, string | undefined>>;
}

/**
 * A Co-authored-by trailer with one address. A line with more than one names no one, since one could be a person's.
 * No two of its parts can match the same text, so the time it takes grows only as fast as the message, which anyone
 * who commits can make as long as they like.
 */
const CO_AUTHOR = /^co-authored-by:[^<>\r\n]*<([^<>\s]+)>[ \t]*\r?$/gim;

/** The evidence a variable of the shell gives. Only PUSHFUSE_AGENT's value is kept, and only when it names an agent. */
function variableEvidence(name: string, value: string): Evidence | undefined {
  const given = lower(value.trim());
  if (OFF.has(given)) return undefined;
  if (name !== AGENT_VARIABLE) return evidenceFor('environment', name);
  return evidenceFor('environment', agentOfName(given) === null ? name : `${name}=${given}`);
}

// The evidence that decides, group by group, in the order attribute reads it.
const startedTheRun = (e: Evidence): boolean => e.kind === 'actor';
const isLikely = (e: Evidence): boolean => e.strength === 'likely';
const startedThisAttempt = (e: Evidence): boolean => e.kind === 'triggering-actor';

/** The first piece of evidence that names each agent, in the order found. */
function firstForEach(list: readonly Evidence[]): Map<string, Evidence> {
  const first = new Map<string, Evidence>();
  for (const e of list) if (e.agent !== null && !first.has(e.agent)) first.set(e.agent, e);
  return first;
}

/**
 * Each piece once, and no more than MAX_EVIDENCE of them. When there are more, the pieces kept are, in turn: the
 * first two agents each group that decides names (see attribute), which is all the answer depends on; the first piece
 * for every known agent, then for every other one, which budgetAgents reads; and then the rest. They stay in the order
 * they were found. So the answer is the one all of the evidence gives, and no evidence, however much, takes a run out
 * of the budget of a known agent that it names.
 */
function settle(found: Iterable<Evidence | undefined>): Evidence[] {
  const seen = new Set<string>();
  const all: Evidence[] = [];
  for (const e of found) {
    if (!e) continue;
    const key = `${e.kind}\0${e.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(e);
  }
  if (all.length <= MAX_EVIDENCE) return all;
  const kept = new Set<Evidence>();
  const keep = (list: Iterable<Evidence>): void => {
    for (const e of list) if (kept.size < MAX_EVIDENCE) kept.add(e);
  };
  for (const group of [startedTheRun, isLikely, startedThisAttempt]) keep([...firstForEach(all.filter(group)).values()].slice(0, 2));
  const first = firstForEach(all);
  keep([...first].filter(([agent]) => KNOWN_IDS.has(agent)).map(([, e]) => e));
  keep(first.values());
  keep(all);
  return all.filter((e) => kept.has(e));
}

/** The evidence in the facts, accounts first and commits last, as there can be many of them. */
export function gather(facts: Facts): Evidence[] {
  const found: (Evidence | undefined)[] = [];
  if (facts.actor) found.push(evidenceFor('actor', facts.actor));
  if (facts.triggeringActor) found.push(evidenceFor('triggering-actor', facts.triggeringActor));
  if (facts.pullRequestAuthor) found.push(evidenceFor('pull-request-author', facts.pullRequestAuthor));
  if (facts.branch) found.push(evidenceFor('branch', facts.branch.replace(/^refs\/heads\//, '')));
  for (const name of VARIABLES) {
    const value = facts.env?.[name];
    if (value !== undefined) found.push(variableEvidence(name, value));
  }
  for (const commit of facts.commits ?? []) {
    if (commit.authorEmail) found.push(evidenceFor('commit-author', commit.authorEmail));
    // The subject line is no trailer.
    const message = commit.message ?? '';
    const body = message.includes('\n') ? message.slice(message.indexOf('\n') + 1) : '';
    for (const [, email] of body.matchAll(CO_AUTHOR)) found.push(evidenceFor('co-author', email!));
  }
  return settle(found);
}

const agentsIn = (list: readonly Evidence[]): Set<string> => new Set(list.flatMap((e) => (e.agent === null ? [] : [e.agent])));

/**
 * The answer the evidence gives, reached in three steps:
 * 1. When the account that started the run is an agent's, that agent, confirmed, whatever the rest says.
 * 2. Otherwise, when the likely evidence names one agent, that agent: confirmed when the account that started this
 *    attempt is the same agent's, and likely when it is not.
 * 3. Otherwise, when the account that started this attempt is an agent's, that agent, confirmed. An app that starts a
 *    person's run again names it only here, so that a retry never takes a run from the agent it is for.
 * When a step finds more than one agent, or the evidence only shows that some agent is at work, the answer is unknown.
 * Evidence that disagrees stays in the list, to be shown.
 */
export function attribute(evidence: readonly Evidence[]): Attribution {
  const list = [...evidence];
  const answer = (agent: string | null, confidence: Confidence): Attribution => ({ agent, confidence, evidence: list });
  const unknown = answer(null, 'unknown');
  const named = (group: (e: Evidence) => boolean): string[] => [...agentsIn(list.filter(group))];
  const actor = named(startedTheRun);
  if (actor.length > 0) return actor.length === 1 ? answer(actor[0]!, 'confirmed') : unknown;
  const likely = named(isLikely);
  const attempt = named(startedThisAttempt);
  if (likely.length > 1) return unknown;
  if (likely.length === 1) return answer(likely[0]!, attempt.length === 1 && attempt[0] === likely[0] ? 'confirmed' : 'likely');
  return attempt.length === 1 ? answer(attempt[0]!, 'confirmed') : unknown;
}

export const attributeFacts = (facts: Facts): Attribution => attribute(gather(facts));

/** The answer the evidence found gives, with each piece once and no more of them than gather keeps. */
export const attributeEvidence = (found: Iterable<Evidence | undefined>): Attribution => attribute(settle(found));

/**
 * The agents whose budgets count a run: its agent, or, when the evidence cannot name one, UNKNOWN and every agent the
 * evidence names, so that evidence for a second agent never takes a run out of the first one's budget. Empty when
 * nothing points to an agent at all.
 */
export function budgetAgents(a: Attribution): string[] {
  if (a.agent !== null) return [a.agent];
  return a.evidence.length > 0 ? [UNKNOWN, ...agentsIn(a.evidence)] : [];
}

/** Whether the budget of one agent, or of UNKNOWN, counts this run. The budget's agent is as parseAgentId gives it. */
export const countsFor = (budgetAgent: string, a: Attribution): boolean => budgetAgents(a).includes(budgetAgent);

/**
 * A budget's agent as a person writes it: a known agent by its id or its login, any GitHub App by its login, UNKNOWN,
 * or a name of their own as they set it in PUSHFUSE_AGENT. Undefined for anything else.
 */
export function parseAgentId(value: string): string | undefined {
  const id = lower(value.trim());
  if (!ID.test(id) || UNNAMED.has(id) || OFF.has(id)) return undefined;
  return agentOfId(id) ?? UNKNOWN;
}

export const isKnownAgent = (id: string): boolean => KNOWN_IDS.has(id);

const PHRASE: Record<EvidenceKind, (value: string) => string> = {
  actor: (v) => `the run was started by ${v}`,
  'triggering-actor': (v) => `this attempt was started by ${v}`,
  'pull-request-author': (v) => `the pull request was opened by ${v}`,
  'commit-author': (v) => `a commit is authored by ${v}`,
  'co-author': (v) => `a commit is co-authored by ${v}`,
  branch: (v) => `the branch is ${v}`,
  environment: (v) => `the shell has ${v.includes('=') ? v : `${v} set`}`,
};

/** One piece of evidence, as a clause: "the run was started by Copilot". */
export const phrase = (e: Evidence): string => PHRASE[e.kind](e.value);

/** Evidence as clauses in one list: "the shell has CLAUDECODE set and the branch is claude/fix". */
export function phrases(list: readonly Evidence[]): string {
  const all = list.map(phrase);
  return all.length < 3 ? all.join(' and ') : `${all.slice(0, -1).join(', ')}, and ${all.at(-1)}`;
}

/** "copilot, confirmed", "claude, likely" or "unknown". */
export const label = (a: Attribution): string => (a.agent === null ? UNKNOWN : `${a.agent}, ${a.confidence}`);

/** The kinds of evidence, in order and each once: "actor, branch". For tables, where the full sentences do not fit. */
export const evidenceKinds = (a: Attribution): string => [...new Set(a.evidence.map((e) => e.kind))].join(', ') || 'none';

/**
 * The answer and everything behind it, as one sentence or two. The evidence that decided comes first:
 * "copilot, confirmed: the run was started by Copilot. Also seen: the branch is copilot/fix."
 * "unknown: the evidence points to more than one agent: ..."
 * "unknown: nothing points to an agent."
 */
export function describe(a: Attribution): string {
  if (a.evidence.length === 0) return `${UNKNOWN}: nothing points to an agent.`;
  if (a.agent === null) {
    const why = agentsIn(a.evidence).size > 1 ? 'the evidence points to more than one agent' : 'an agent is at work, but nothing says which';
    return `${UNKNOWN}: ${why}: ${phrases(a.evidence)}.`;
  }
  const decided = (e: Evidence): boolean => e.agent === a.agent && e.strength === a.confidence;
  const rest = a.evidence.filter((e) => !decided(e));
  const also = rest.length ? ` Also seen: ${phrases(rest)}.` : '';
  return `${label(a)}: ${phrases(a.evidence.filter(decided))}.${also}`;
}

/**
 * An attribution read back from JSON, such as a ledger line, or undefined when it has no list of evidence. The
 * answer is worked out again from the evidence, never taken as written, so a line edited by hand, or written by a
 * version that knew other agents, says only what its evidence shows now. Evidence of a kind not in `kinds`, or
 * that shows nothing now, is left out.
 */
export function parseAttribution(v: unknown, kinds: readonly EvidenceKind[] = EVIDENCE_KINDS): Attribution | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { evidence } = v as Record<string, unknown>;
  if (!Array.isArray(evidence)) return undefined;
  return attributeEvidence(evidence.map((item: unknown) => parseEvidence(item, kinds)));
}

/** One piece of evidence, worked out again from its kind and value, so a value cannot claim an agent it does not show. */
export function parseEvidence(v: unknown, kinds: readonly EvidenceKind[] = EVIDENCE_KINDS): Evidence | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { kind, value } = v as Record<string, unknown>;
  if (!(kinds as readonly unknown[]).includes(kind) || typeof value !== 'string') return undefined;
  return evidenceFor(kind as EvidenceKind, value);
}
