#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { UNKNOWN, describe, label, phrases } from '@pushfuse/core/attribution';
import { usd } from '@pushfuse/core/money';
import { PRICE_LIST } from '@pushfuse/core/pricing';
import { basis, sourceNote } from '@pushfuse/core/sources';
import { CONFIG_FILE, DEFAULTS, loadConfig } from './config.ts';
import { isMeasured } from './estimate.ts';
import type { FileFix } from './edit.ts';
import { fixRepo } from './fix.ts';
import { defaultBranch, originSlug, parseSlug, pushScenario, repoRoot, stateDir, tryGit } from './git.ts';
import { type Account, GitHub, GitHubError, findToken, learnDurations } from './github.ts';
import { guardRepo } from './guard.ts';
import { arm, checkPush, disarm, shellAgent } from './hook.ts';
import { Ledger, type PushEntry, attributionOf, olderAgent, withinHour } from './ledger.ts';
import { LONGEST_JOB_MS, MAX_RECONCILE_DAYS, type Period, type UsageRow, lastFullDays, monthsOf, readUsage, reconcile } from './reconcile.ts';
import { type RemoteRepo, fetchRepo, readSlug } from './remote.ts';
import { loadRepo } from './repo.ts';
import { type Line, buildReport, fetchHistory, jobCosts, reportCsv } from './report.ts';
import { type Finding, countJobs, scan } from './scan.ts';
import { SELF, bold, clip, dim, green, red, table, yellow } from './ui.ts';
import { type Repo, jobsForPush, parseWorkflow } from './workflow.ts';

const HELP = `${bold('pushfuse')}: a fuse for your CI bill

  ${bold('init')}       Scan, then fix, guard and arm in one go. Asks before it changes anything.
  ${bold('scan')}       What one push can cost, and what makes it expensive. Works offline.
             Add owner/name to look at a repository on GitHub instead of this one.
  ${bold('fix')}        Add missing time limits and stop outdated runs. Shows the change first.
  ${bold('arm')}        Install a git hook that stops pushes once a limit is reached.
  ${bold('guard')}      Put the same limit in front of your jobs on GitHub. Shows the change first.
  ${bold('disarm')}     Remove the hook.
  ${bold('status')}     What this clone has pushed in the last 24 hours.
  ${bold('reset')}      Start the count again after the fuse has blown.
  ${bold('report')}     Where the minutes really went, from GitHub's run history.
  ${bold('reconcile')}  Compare that, day by day, with what GitHub invoiced. Needs an owner's token.
  ${bold('stop')}       Cancel every run that is queued or running now.

Options
  --here              scan: use the current branch and committed changes since origin
  --branch <name>     scan: pretend to push this branch (default: a feature branch with an open PR)
  --pushes <n>        scan: pushes a day for the agent estimate (default 50)
  --gap <minutes>     scan: time between two pushes (default 5)
  --max-usd <n>       scan: exit with 1 when the worst case for one push is higher
  --timeout <n>       fix, init: time limit for jobs we have no history for (default 30)
  --write             fix, guard: change the files. init: do it without asking
  --repo <owner/name> report, reconcile, stop: another repository (default: origin)
  --days <n>          report: how far back to look (default 7)
                      reconcile: whole days before today (default 7, at most ${MAX_RECONCILE_DAYS})
  --public            scan: price standard runners at $0, as GitHub does for public repositories
  --yes               stop: really cancel. init: do it without asking
  --json              scan, report, reconcile: print JSON
  --csv               report: print one line per billed job, for a spreadsheet

Exit codes
  0  done
  1  over a limit (a stopped push, or scan --max-usd), fix or guard found changes to make,
     or something is left for you to do (the message says what)
  2  the command could not run, for example outside a git repository
`;

class UserError extends Error {}

const { values: opt, positionals } = parse();
function parse() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        here: { type: 'boolean' },
        branch: { type: 'string' },
        pushes: { type: 'string' },
        gap: { type: 'string' },
        'max-usd': { type: 'string' },
        timeout: { type: 'string' },
        write: { type: 'boolean' },
        repo: { type: 'string' },
        days: { type: 'string' },
        public: { type: 'boolean' },
        yes: { type: 'boolean' },
        json: { type: 'boolean' },
        csv: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (e) {
    console.error(`pushfuse: ${(e as Error).message}`);
    process.exit(2);
  }
}

function number(name: 'pushes' | 'gap' | 'max-usd' | 'timeout' | 'days', fallback: number): number {
  const raw = opt[name];
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (raw.trim() === '' || !(n >= 0)) throw new UserError(`--${name} should be a number, 0 or more`);
  return n;
}

const cwd = process.cwd();
const inGit = (): boolean => tryGit(cwd, 'rev-parse', '--git-dir') !== undefined;
const needGit = (): void => {
  if (!inGit()) throw new UserError('run this inside a git repository');
};
const ledger = (): Ledger => new Ledger(stateDir(cwd));
const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
const print = (s = ''): void => console.log(s);

function currentPush() {
  needGit();
  const branch = tryGit(cwd, 'branch', '--show-current');
  if (!branch) throw new UserError('scan --here needs a branch. Switch to a branch to leave detached HEAD.');
  const to = tryGit(cwd, 'rev-parse', '--verify', 'HEAD');
  if (!to) throw new UserError('scan --here needs a commit on the current branch');
  return pushScenario(cwd, 'origin', defaultBranch(cwd), { branch, from: `refs/remotes/origin/${branch}`, to });
}

/** Look at this clone, or at a repository on GitHub when one is named. */
async function runScan(name?: string, next = true): Promise<void> {
  if (opt.here && (name !== undefined || opt.repo !== undefined || opt.branch !== undefined)) {
    throw new UserError('scan --here uses the current branch. Omit the repository name, --repo and --branch.');
  }
  const here = opt.here ? currentPush() : undefined;
  let remote: RemoteRepo | undefined;
  if (name !== undefined) {
    const slug = readSlug(name);
    if (!slug) throw new UserError(`"${name}" is not a repository. Write it as owner/name`);
    remote = await fetchRepo(slug, { token: findToken(process.env), api: process.env.GITHUB_API_URL });
  }
  const root = repoRoot(cwd);
  const repo = remote?.repo ?? loadRepo(root);
  if (!here && repo.workflows.length === 0 && repo.errors.length === 0) {
    print(`No workflows ${remote ? `run in ${remote.slug}` : 'found in .github/workflows'}, so pushes ${remote ? 'there' : 'here'} cost nothing.`);
    return;
  }
  const config = remote ? DEFAULTS : loadConfig(root);
  const publicRepo = opt.public ?? remote?.publicRepo ?? config.publicRepo;
  // Public repositories are not billed, so show what the same jobs would cost in a private one.
  const asPrivate = remote?.publicRepo && !opt.public;
  const base = here?.defaultBranch ?? remote?.defaultBranch ?? defaultBranch(cwd);
  const branch = here?.branch ?? opt.branch ?? 'feature/example';
  const repository = remote?.slug ?? originSlug(cwd);
  const durations = !remote && inGit() ? ledger().durations() : {};
  const result = scan(repo, {
    scenario: here ?? { branch, defaultBranch: base, pullRequest: branch !== base },
    pushes: number('pushes', 50),
    gap: number('gap', 5),
    publicRepo,
    asPrivate,
    assumeMinutes: config.assumeMinutes,
    durations,
    repository,
  });
  let excludedWorkflows = 0;
  if (here) {
    const unfiltered = jobsForPush(repo, { branch, defaultBranch: base, pullRequest: here.pullRequest }, { repository, publicRepo });
    const excluded = new Set(unfiltered.map((job) => job.startedBy));
    for (const job of result.jobs) excluded.delete(job.startedBy);
    excludedWorkflows = excluded.size;
  }
  const max = opt['max-usd'] === undefined ? Infinity : number('max-usd', 0);
  if (result.perPush.worst > max) process.exitCode = 1;

  if (opt.json) {
    print(JSON.stringify({
      ...(remote && { repository: remote.slug, disabled: remote.disabled }),
      ...(here && { scenario: { ...here, files: here.files ?? null, prFiles: here.prFiles ?? null }, excludedWorkflows }),
      ...result, errors: repo.errors, cost: basis('estimated'), pricesCheckedOn: PRICE_LIST.version,
    }, null, 2));
    return;
  }

  const { jobs, perPush, agentDay } = result;
  const target = branch === base ? `to ${base}` : `to ${here ? branch : 'a branch'} with an open pull request`;
  const { text, notes } = countJobs(jobs);
  print();
  print(bold(`${remote ? `${remote.slug}: one` : 'One'} push ${target} starts ${text}.`));
  if (here) {
    print(dim(`Path filters leave out ${count(excludedWorkflows, 'workflow')} for this push.`));
    if (!here.files) notes.push('Push files unknown. Counting all push paths.');
    if (here.pullRequest && !here.prFiles) notes.push('Pull request files unknown. Counting all pull request paths.');
  }
  if (remote?.disabled.length) notes.push(`${count(remote.disabled.length, 'workflow')} switched off on GitHub, so not counted.`);
  for (const note of notes) print(dim(note));
  print();
  if (publicRepo && !asPrivate && perPush.worst === 0) {
    print('They cost nothing, because standard runners are free in public repositories.');
    return;
  }
  print(table([
    ['If every job ends within a minute', usd(perPush.lowest)],
    [isMeasured({ durations }) ? 'If every job takes its usual time' : `If every job takes ${config.assumeMinutes} minutes`, usd(perPush.expected)],
    ['If every job hangs until GitHub stops it', usd(perPush.worst)],
  ]));
  print();
  print(`An agent that pushes ${agentDay.pushes} times in a day: about ${bold(usd(agentDay.expected))}, and up to ${red(usd(agentDay.worst))} if jobs hang.`);

  const tag = (f: Finding): string => (f.level === 'high' ? red('HIGH') : f.level === 'medium' ? yellow('MED ') : dim('INFO'));
  if (result.findings.length) print(`\n${bold('What makes it expensive')}`);
  const shown = result.findings.slice(0, 12);
  for (const f of shown) print(`  ${tag(f)}  ${f.where}: ${f.problem}${f.usd ? dim(` (${usd(f.usd)})`) : ''}`);
  if (result.findings.length > shown.length) print(dim(`  and ${result.findings.length - shown.length} more, see --json`));
  for (const e of repo.errors) print(`  ${yellow('SKIP')}  ${e.path}: ${e.message}`);

  print();
  const where = remote ? 'in a clone, ' : '';
  if (next && result.findings.some((f) => f.fixable)) print(`Next: ${where}${bold(`${SELF} fix`)} shows a repair, and ${bold(`${SELF} arm`)} stops runaway pushes.`);
  else if (next) print(`Next: ${where}${bold(`${SELF} arm`)} stops runaway pushes.`);
  if (asPrivate) print(dim('This repository is public, so standard runners are free. The dollars show what a private one would pay.'));
  print(dim(sourceNote('estimated')));
  if (remote) return;
  if (!isMeasured({ durations })) print(dim(`The ${config.assumeMinutes} minutes are a guess. Run "${SELF} report" once to use your real run times.`));
  if (!publicRepo) print(dim('The prices are for a private repository. For a public one, add --public.'));
}

function planFixes(repo: Repo): FileFix[] {
  const timeout = number('timeout', 30);
  if (timeout < 1) throw new UserError('--timeout should be at least 1');
  return fixRepo(repo, inGit() ? ledger().durations() : {}, timeout);
}

function runFix(): void {
  showEdits(planFixes(loadRepo(repoRoot(cwd))), 'fix', 'Nothing to fix.', 'Check that no job needs longer than its new limit, then commit.');
}

function runGuard(): void {
  showEdits(
    guardRepo(loadRepo(repoRoot(cwd))),
    'guard',
    'Nothing to guard.',
    `Commit it, then make "fuse" a required check, because GitHub lets skipped jobs through.`,
  );
}

/** Print the planned edits, and return the files they change. */
function printEdits(fixes: FileFix[]): FileFix[] {
  for (const f of fixes) {
    if (!f.edits.length && !f.notes.length) continue;
    print(bold(f.path));
    for (const e of f.edits) {
      print(dim(`  line ${e.line}: ${e.why}`));
      for (const l of e.removed ?? []) print(red(`  - ${l}`));
      for (const l of e.added.filter(Boolean)) print(green(`  + ${l}`));
    }
    for (const n of f.notes) print(yellow(`  not changed: ${n}`));
    print();
  }
  return fixes.filter((f) => f.edits.length);
}

const save = (files: FileFix[]): void => {
  for (const f of files) writeFileSync(join(repoRoot(cwd), f.path), f.text);
};

function showEdits(fixes: FileFix[], command: string, nothing: string, next: string): void {
  const changed = printEdits(fixes);
  if (changed.length === 0) {
    print(nothing);
    return;
  }
  const files = count(changed.length, 'file');
  if (opt.write) {
    save(changed);
    print(green(`Changed ${files}.`) + ` ${next}`);
    return;
  }
  print(`Run ${bold(`${SELF} ${command} --write`)} to change ${files}.`);
  // Changes are still to be made, so a CI step running `pushfuse guard` fails until they are.
  process.exitCode = 1;
}

async function agree(question: string): Promise<boolean> {
  if (opt.yes || opt.write) return true;
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await rl.question(`${question} [y/N] `)).trim());
  } catch {
    print(); // Ctrl+D is a no.
    return false;
  } finally {
    rl.close();
  }
}

/** Everything a new repository needs, shown first and written only after a yes. */
async function runInit(): Promise<void> {
  needGit();
  await runScan(undefined, false);
  const repo = loadRepo(repoRoot(cwd));
  if (repo.workflows.length === 0) return;
  // Guard the fixed files rather than the originals, so one write carries both.
  const fixed = planFixes(repo);
  const guarded = guardRepo({ ...repo, workflows: fixed.map((f) => parseWorkflow(f.path, f.text)) });
  print();
  for (const [title, edits] of [['Time limits and cancel rules', fixed], ['A fuse in front of your jobs', guarded]] as const) {
    print(bold(title));
    if (!printEdits(edits).length) print('  Nothing to add.\n');
  }
  const changed = guarded.filter((f, i) => f.text !== repo.workflows[i]!.text);
  const files = count(changed.length, 'file');
  if (!(await agree(changed.length ? `Change ${files} and install the push hook?` : 'Install the push hook?'))) {
    print(`Nothing was changed. Run ${bold(`${SELF} init --yes`)} to make these changes.`);
    return;
  }
  save(changed);
  if (changed.length) print(green(`Changed ${files}.`));
  runArm();
  if (!changed.length) return;
  const origin = tryGit(cwd, 'remote', 'get-url', 'origin') ?? '';
  const rules = origin.includes('github.com') ? ` at https://github.com/${parseSlug(origin)}/settings/rules` : '';
  print('\nNext: commit and push the workflow changes.');
  if (guarded.some((f) => f.edits.length)) print(`Then make "fuse" a required check${rules}, because GitHub lets skipped jobs through.`);
}

function runArm(): void {
  needGit();
  const root = repoRoot(cwd);
  const { limits } = loadConfig(root);
  const bundle = fileURLToPath(import.meta.url);
  if (!bundle.endsWith('js')) throw new UserError('build first with "npm run build", then run dist/pushfuse.js');
  const result = arm(cwd, bundle);
  if (!result.ok) {
    print(
      yellow(
        result.shared
          ? 'Your git hooks are in a folder that other repositories may share, so pushfuse did not change it.'
          : 'This repository already has a pre-push hook, and pushfuse did not change it.',
      ),
    );
    print(`Add this line to ${result.path}, before anything that reads standard input:\n\n  ${result.line}\n`);
    process.exitCode = 1;
    return;
  }
  print(green('Armed.') + ` Pushes from this clone and its worktrees stop at:`);
  print(table([
    ['Pushes to one branch in an hour', String(limits.pushesPerHour)],
    ['One branch in 24 hours', usd(limits.usdPerBranchPerDay)],
    ['The whole repository in 24 hours', usd(limits.usdPerDay)],
  ]));
  print(dim(`Change the limits in ${CONFIG_FILE}. Run "${SELF} disarm" to remove the hook.`));
}

async function runPrePush(): Promise<void> {
  try {
    const verdict = await checkPush({ cwd, remote: positionals[1] || 'origin', stdin: readFileSync(0, 'utf8'), env: process.env });
    if (verdict.message) console.error(verdict.message);
    if (!verdict.allowed) process.exitCode = 1;
  } catch (e) {
    // A bug or a broken config must never keep someone from pushing their work.
    console.error(`pushfuse: could not check this push, so it was let through (${(e as Error).message})`);
  }
}

function runStatus(): void {
  needGit();
  const { limits } = loadConfig(repoRoot(cwd));
  const now = Date.now();
  const recent = ledger().recent(now);
  if (recent.length === 0) {
    print('No pushes counted in the last 24 hours.');
    return;
  }
  const who = new Map(recent.map((e) => [e, whoPushed(e)]));
  const rows = [...Map.groupBy(recent, (e) => e.branch)].map(([branch, list]) => [
    clip(branch, 40),
    `${list.filter((e) => withinHour(e, now)).length} in the last hour`,
    `${list.length} in 24 hours`,
    usd(list.reduce((s, e) => s + e.usd, 0)),
    [...new Set(list.map((e) => who.get(e)!.label))].join('; '),
  ]);
  print(table(rows));
  print('\nWho pushed, and what shows it:');
  const groups = [...Map.groupBy(recent, (e) => who.get(e)!.text)];
  const width = Math.max(...groups.map(([, list]) => String(list.length).length));
  for (const [text, list] of groups) print(`  ${String(list.length).padStart(width)} ${list.length === 1 ? 'push  ' : 'pushes'}  ${text}`);
  print(`\nTotal: ${bold(usd(recent.reduce((s, e) => s + e.usd, 0)))} of ${usd(limits.usdPerDay)}, estimated.`);
  // A push checked before price lists had versions names none, and counts as older too.
  const older = recent.filter((e) => e.prices !== PRICE_LIST.version).length;
  if (older) print(dim(`${older} of these pushes ${older === 1 ? 'was' : 'were'} estimated with an earlier price list.`));
}

/** Which agent a counted push was for: a label for the table, and the whole answer with its evidence. */
function whoPushed(e: PushEntry): { label: string; text: string } {
  const a = attributionOf(e);
  if (a) return { label: label(a), text: describe(a) };
  const older = olderAgent(e);
  const name = older ?? 'no agent';
  const found = older === undefined ? 'none' : older === UNKNOWN ? 'an agent with no name' : 'it';
  return { label: `${name}, no evidence`, text: `${name}, no evidence: counted by pushfuse 1.3 or earlier, which found ${found} in the shell's variables and kept no evidence.` };
}

async function runReset(): Promise<void> {
  needGit();
  const shell = shellAgent(process.env);
  if (shell) {
    throw new UserError(`"reset" is for the person in charge, and this shell belongs to an agent (${label(shell)}: ${phrases(shell.evidence)}). Ask them to run it.`);
  }
  const l = ledger();
  await l.locked(() => l.append({ type: 'reset', at: Date.now() }));
  print(green('Fuse reset.') + ' The count starts again from zero.');
}

function client(): { gh: GitHub; slug: string } {
  const slug = opt.repo ?? originSlug(cwd);
  if (!slug || !/^[\w.-]+\/[\w.-]+$/.test(slug)) throw new UserError('name the repository with --repo owner/name');
  return { slug, gh: new GitHub(slug, findToken(process.env)) };
}

async function runReport(): Promise<void> {
  if (opt.json && opt.csv) throw new UserError('choose --json or --csv, not both');
  const { gh, slug } = client();
  const days = number('days', 7);
  const now = Date.now();
  const publicRepo = opt.public ?? (await gh.isPublic());
  const history = await fetchHistory(gh, new Date(now - days * 86_400_000));
  // Public repositories are not billed, so show what the same runs would cost in a private one.
  const r = buildReport(history, false, now);
  if (inGit() && slug === originSlug(cwd)) ledger().saveDurations(learnDurations(history));
  if (opt.csv) {
    process.stdout.write(reportCsv(jobCosts(history, false, now), slug));
    return;
  }
  if (opt.json) {
    print(JSON.stringify({ repository: slug, days, publicRepo, cost: basis('measured'), ...r }, null, 2));
    return;
  }
  if (r.runs === 0) {
    print(`No runs in ${slug} in the last ${count(days, 'day')}.`);
    return;
  }
  print(`\n${bold(slug)}, last ${count(days, 'day')}: ${count(r.runs, 'run')}, ${count(r.total.minutes, 'minute')}, ${bold(usd(r.total.usd))} measured`);
  if (publicRepo) print(dim('This repository is public, so standard runners are free. The dollars show what a private one would pay.'));
  if (r.outdated.minutes) print(`${red(usd(r.outdated.usd))} of that ran after a newer push had already replaced it. ${bold(`${SELF} fix`)} stops that.`);
  const section = (title: string, lines: Line[]): void => {
    print(`\n${bold(title)}`);
    print(table(lines.slice(0, 5).map((l) => [clip(l.name, 44), count(l.runs, 'run'), `${l.minutes} min`, usd(l.usd)])));
  };
  section('By branch', r.branches);
  section('By workflow', r.workflows);
  section('By who started it', r.actors);
  print(`\n${bold('By agent')}`);
  print(table(r.agents.slice(0, 5).map((l) => [l.name, count(l.runs, 'run'), `${l.minutes} min`, usd(l.usd), l.evidence.length ? `from ${l.evidence.join(', ')}` : 'nothing points to an agent'])));
  print(dim(`"${SELF} report --csv" says what shows the agent of each run.`));
  if (history.length >= 1000) print(yellow('\nGitHub lists at most 1,000 runs, so older ones are missing. Try fewer --days.'));
  print(dim(`\n${sourceNote('measured')}`));
  print(dim(`GitHub's invoice has the final word: "${SELF} reconcile" compares the two.`));
}

/** The months of the billing report that the period touches. A refusal says who may read it, and with what. */
async function invoicedUsage(gh: GitHub, account: Account, period: Period): Promise<{ rows: UsageRow[]; unreadable: number }> {
  const rows: UsageRow[] = [];
  let unreadable = 0;
  for (const { year, month } of monthsOf(period)) {
    let body: unknown;
    try {
      body = await gh.billingUsage(account, year, month);
    } catch (e) {
      if (!(e instanceof GitHubError) || (e.kind !== 'forbidden' && e.kind !== 'not-found')) throw e;
      const who = account.organization ? `an owner or billing manager of ${account.login}` : account.login;
      const scope = e.scopes?.split(',')[0]?.trim();
      const how = scope ? ` GitHub accepts a token with the "${scope}" scope. With the gh CLI: gh auth refresh -h github.com -s ${scope}` : '';
      throw new UserError(
        `GitHub would not show the billing usage of ${account.login} (it answered ${e.status}). It shows it only to ${who}, with a classic token: fine-grained tokens don't work here.${how}`,
      );
    }
    const part = readUsage(body);
    rows.push(...part.rows);
    unreadable += part.unreadable;
  }
  return { rows, unreadable };
}

async function runReconcile(): Promise<void> {
  const { gh, slug } = client();
  const days = number('days', 7);
  if (!Number.isInteger(days) || days < 1 || days > MAX_RECONCILE_DAYS) {
    throw new UserError(`--days should be a whole number from 1 to ${MAX_RECONCILE_DAYS} for reconcile`);
  }
  const period = lastFullDays(days, Date.now());
  const { publicRepo, owner } = await gh.repository();
  // The report first: without it there is nothing to compare, and it costs one request where the history costs many.
  const usage = await invoicedUsage(gh, owner, period);
  const runsFrom = new Date(period.since - LONGEST_JOB_MS);
  const history = await fetchHistory(gh, runsFrom);
  const r = reconcile(history, usage, { repository: slug, account: owner, period, publicRepo });
  const from = period.days[0]!;
  const to = period.days.at(-1)!;
  const cut = history.length >= 1000;
  if (opt.json) {
    const sources = { measured: basis('measured'), invoiced: basis('invoiced') };
    print(JSON.stringify({ ...r, from, to, publicRepo, runsFrom: runsFrom.toISOString(), historyCut: cut, sources }, null, 2));
    return;
  }

  print(`\n${bold(slug)}, ${from} to ${to}, in UTC days`);
  const footer = (): void => {
    print(`All Actions minutes of ${owner.login} in these days: ${usd(r.accountMinutes.gross)} at list price, ${usd(r.accountMinutes.net)} charged.`);
    if (r.unreadable) print(yellow(`GitHub's report had ${count(r.unreadable, 'row')} that pushfuse could not read, left out of the totals. Please open an issue.`));
  };
  if (!r.byRepository) {
    print(yellow(`GitHub's billing report for ${owner.login} names no repository, so none of it can be matched to ${slug}.`));
    footer();
    return;
  }
  const spent = (minutes: number, dollars: number): string => `${minutes} min  ${usd(dollars)}`;
  print(table([
    ['', 'Measured', 'Invoiced', 'Charged'],
    ...r.days.map((d) => [d.day, spent(d.measured.minutes, d.measured.usd), spent(d.invoiced.minutes, d.invoiced.gross), usd(d.invoiced.net)]),
    ['Total', spent(r.total.measured.minutes, r.total.measured.usd), spent(r.total.invoiced.minutes, r.total.invoiced.gross), usd(r.total.invoiced.net)],
  ]));
  print();

  const { measured, invoiced } = r.total;
  const cents = (n: number): number => Math.round(n * 100);
  const gap = invoiced.gross - measured.usd;
  if (cents(invoiced.gross) === cents(measured.usd)) print('The run history and the invoice agree.');
  else if (invoiced.minutes === measured.minutes) {
    print(`The minutes agree, so the ${usd(Math.abs(gap))} between them is in the price per minute, from the price list of ${PRICE_LIST.version}.`);
  } else if (gap > 0) {
    const before = `${runsFrom.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    const missing = [`runs created before ${before}`, 'runs deleted since', ...(cut ? ['runs past the 1,000 that GitHub lists'] : [])];
    const list = `${missing.slice(0, -1).join(', ')} or ${missing.at(-1)}`;
    print(`GitHub invoiced ${usd(gap)} more than the run history shows. The history has no ${list}.`);
  } else print(`The run history shows ${usd(-gap)} more than GitHub invoiced.`);
  if (r.guessed.length) print(`Priced as a guess, because they are not on GitHub's price list: ${r.guessed.join('; ')}.`);
  if (r.other.gross > 0) print(`Storage and other Actions usage of ${slug}, which job times can't show: ${usd(r.other.gross)} at list price, ${usd(r.other.net)} charged.`);
  footer();

  print(dim(`\n${sourceNote('measured')} A job counts on the UTC day it finished.`));
  print(dim(`${sourceNote('invoiced')} "Invoiced" is at list price, "Charged" after the usage your plan includes.`));
}

async function runStop(): Promise<void> {
  const { gh, slug } = client();
  const runs = await gh.activeRuns();
  if (runs.length === 0) {
    print(`Nothing is running in ${slug}.`);
    return;
  }
  for (const r of runs) print(`  ${clip(r.name, 30)}  ${dim(clip(r.head_branch ?? '', 40))}  ${r.status}`);
  if (!opt.yes) {
    print(`\nRun ${bold(`${SELF} stop --yes`)} to cancel ${runs.length === 1 ? 'this run' : `these ${runs.length} runs`}.`);
    return;
  }
  const results = await Promise.allSettled(runs.map((r) => gh.cancel(r.id)));
  const failed = results.filter((x) => x.status === 'rejected');
  print(green(`\nAsked GitHub to cancel ${runs.length - failed.length} of ${runs.length}.`));
  if (failed.length) {
    print(yellow(String((failed[0]!.reason as Error).message)));
    process.exitCode = 1;
  }
}

const commands: Record<string, () => void | Promise<void>> = {
  init: runInit,
  scan: () => runScan(positionals[1]),
  fix: runFix,
  arm: runArm,
  guard: runGuard,
  disarm: () => {
    needGit();
    print(disarm(cwd) ? 'Disarmed. The hook is gone.' : 'There was no pushfuse hook to remove.');
  },
  status: runStatus,
  reset: runReset,
  report: runReport,
  reconcile: runReconcile,
  stop: runStop,
  'pre-push': runPrePush,
};

const name = positionals[0] ?? (opt.help || opt.version ? '' : 'scan');
try {
  if (opt.version) print(__VERSION__);
  else if (opt.help || name === 'help') print(HELP);
  else if (opt.here && name !== 'scan') throw new UserError('--here is only for scan');
  else if (!Object.hasOwn(commands, name)) throw new UserError(`there is no "${name}" command, see pushfuse --help`);
  else await commands[name]!();
} catch (e) {
  console.error(`pushfuse: ${(e as Error).message}`);
  process.exitCode = 2;
}

declare const __VERSION__: string;
