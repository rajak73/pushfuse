import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { BudgetError, addBudget, disableBudget, listBudgets } from '../src/budgets/admin.ts';
import { NOW, budget, decision, setup } from './asking.ts';
import { API_ROOT } from './helpers.ts';

const refused = (message: string) => (e: unknown) => e instanceof BudgetError && e.message === message;

test('a budget is checked before it is stored', async (t) => {
  const { db } = await setup(t);
  const base = { account: 'acme', scope: 'repository', repository: 'acme/app', period: 'day', onExceed: 'block', limitUsd: 5 } as const;
  const cases: [object, string][] = [
    [{ account: 'nobody' }, 'No account called nobody has installed the App.'],
    [{ scope: 'org' }, 'An org budget counts every repository, so it names none.'],
    [{ repository: undefined }, 'A repository budget names its repository, as owner/name.'],
    [{ scope: 'branch', repository: undefined }, 'A branch budget names its repository, as owner/name.'],
    [{ repository: 'beta/app' }, 'The App of acme cannot see beta/app.'],
    [{ limitUsd: undefined }, 'A budget needs a limit in dollars, in pushes, or both.'],
    [{ limitUsd: -1 }, 'The dollar limit should be a number, 0 or more.'],
    [{ limitUsd: Number.NaN }, 'The dollar limit should be a number, 0 or more.'],
    [{ limitPushes: 1.5 }, 'The push limit should be a whole number, 0 or more.'],
  ];
  for (const [over, message] of cases) await assert.rejects(addBudget(db, { ...base, ...over }), refused(message));
  assert.equal(await db.budget.count(), 0);

  // Logins and names are matched without case, as GitHub matches them.
  const made = await addBudget(db, { ...base, account: 'ACME', repository: 'Acme/App', limitUsd: 5.5, limitPushes: 20 });
  assert.deepEqual({ ...made, id: '' }, {
    id: '',
    scope: 'repository',
    target: 'acme/app',
    period: 'day',
    onExceed: 'block',
    limitUsdMicros: 5_500_000n,
    limitPushes: 20,
    disabled: false,
    usedUsdMicros: 0n,
    pushes: 0,
  });
});

test('the list shows what each budget holds in its current window', async (t) => {
  const { app, db } = await setup(t);
  const daily = await budget(db, { limitUsd: 1 });
  const org = await budget(db, { scope: 'org', repository: undefined, period: 'month', limitPushes: 100, onExceed: 'warn' });
  const branches = await budget(db, { scope: 'branch', limitPushes: 2 });
  await decision(app, { branch: 'feature' }, { estimate: 250_000 });

  const held = async (at: Date) => Object.fromEntries((await listBudgets(db, 'acme', at)).map((b) => [b.id, [b.target, b.usedUsdMicros, b.pushes]]));
  assert.deepEqual(await held(NOW), {
    [daily.id]: ['acme/app', 250_000n, 1],
    [org.id]: ['acme', 250_000n, 1],
    [branches.id]: ['acme/app', null, null],
  });
  // A window that is over shows nothing held; the month goes on.
  assert.deepEqual(await held(new Date(NOW.getTime() + 24 * 60 * 60 * 1000)), {
    [daily.id]: ['acme/app', 0n, 0],
    [org.id]: ['acme', 250_000n, 1],
    [branches.id]: ['acme/app', null, null],
  });
});

test('a disabled budget no longer applies, and keeps its windows', async (t) => {
  const { app, db } = await setup(t);
  const daily = await budget(db, { limitPushes: 0 });
  assert.equal((await decision(app, { runId: 1 })).verdict, 'block');
  await disableBudget(db, 'acme', daily.id);
  await disableBudget(db, 'acme', daily.id);
  assert.equal((await decision(app, { runId: 2 })).verdict, 'allow');
  assert.equal((await listBudgets(db, 'acme'))[0]?.disabled, true);

  await assert.rejects(disableBudget(db, 'acme', '00000000-0000-4000-8000-000000000000'), refused('acme has no budget 00000000-0000-4000-8000-000000000000.'));
  await assert.rejects(disableBudget(db, 'acme', 'nope'), refused('acme has no budget nope.'));
  // beta cannot disable acme's budget.
  await assert.rejects(disableBudget(db, 'beta', daily.id), refused(`beta has no budget ${daily.id}.`));
});

interface Ran {
  code: number;
  stdout: string;
  stderr: string;
}

const cli = (args: string[], env: Record<string, string | undefined>): Promise<Ran> =>
  new Promise((resolve) => {
    execFile(process.execPath, ['src/cli/budgets.ts', ...args], { cwd: API_ROOT, env: { PATH: process.env.PATH, ...env } }, (error, stdout, stderr) =>
      resolve({ code: error ? Number(error.code) : 0, stdout, stderr }),
    );
  });

test('npm run budgets adds, lists and disables budgets', async (t) => {
  const { url } = await setup(t);
  const env = { DATABASE_URL: url };

  const added = await cli(['add', 'acme', '--scope', 'repository', '--repository', 'acme/app', '--period', 'day', '--usd', '5', '--pushes', '10'], env);
  assert.equal(added.code, 0, added.stderr);
  const [header, row] = added.stdout.trim().split('\n');
  assert.match(header!, /^ID\s+SCOPE\s+FOR\s+PERIOD\s+LIMIT\s+USED NOW\s+ON EXCEED\s+STATE$/);
  const id = row!.split(/\s+/)[0]!;
  assert.match(row!, /repository\s+acme\/app\s+day\s+\$5\.00, 10 pushes\s+\$0\.00, 0 pushes\s+block\s+active$/);

  assert.equal((await cli(['add', 'acme', '--scope', 'org', '--period', 'month', '--usd', '200', '--on-exceed', 'warn'], env)).code, 0);
  const listed = await cli(['list', 'acme'], env);
  assert.equal(listed.stdout.trim().split('\n').length, 3);
  assert.match(listed.stdout, /org\s+acme\s+month\s+\$200\.00\s+\$0\.00, 0 pushes\s+warn\s+active/);

  assert.deepEqual(await cli(['disable', 'acme', id], env), { code: 0, stdout: `Budget ${id} no longer applies.\n`, stderr: '' });
  assert.match((await cli(['list', 'acme'], env)).stdout, new RegExp(`${id}.*disabled`));
  assert.deepEqual(await cli(['list', 'beta'], env), { code: 0, stdout: 'beta has no budgets.\n', stderr: '' });

  const errors: [string[], Record<string, string>, RegExp][] = [
    [['add', 'acme', '--scope', 'team', '--period', 'day', '--usd', '1'], env, /^The scope should be one of org, repository, branch, not "team"\.$/],
    [['add', 'acme', '--scope', 'org', '--period', 'day', '--usd', 'lots'], env, /^--usd should be a number, not "lots"\.$/],
    [['add', 'acme', '--scope', 'org', '--usd', '1'], env, /^add needs --scope and --period\.$/],
    [['add', 'acme', '--scope', 'org', '--period', 'day', '--usd', '1', '--limit', '2'], env, /Unknown option '--limit'/],
    [['remove', 'acme'], env, /^Usage: npm run budgets/],
    [['list', 'acme'], {}, /^DATABASE_URL is not set\.$/],
  ];
  for (const [args, withEnv, message] of errors) {
    const ran = await cli(args, withEnv);
    assert.equal(ran.code, 2, `${args.join(' ')}: ${ran.stderr}`);
    assert.match(ran.stderr.trim(), message);
  }
});
