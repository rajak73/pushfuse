/**
 * Set budgets up by hand, until the dashboard does it: npm run budgets -- <command>. It needs DATABASE_URL and
 * nothing else, and changes only the budget table.
 */
import { parseArgs } from 'node:util';
import { fromMicros, usd } from '@pushfuse/core/money';
import { type BudgetSummary, BudgetError, addBudget, disableBudget, listBudgets, parseOnExceed, parsePeriod, parseScope } from '../budgets/admin.ts';
import { createDb } from '../db.ts';

const USAGE = `Usage: npm run budgets -- <command>

  list <account>
  add <account> --scope org|repository|branch|agent [--repository owner/name] [--agent <agent>]
      --period hour|day|month [--usd <dollars>] [--pushes <count>] [--on-exceed block|warn]
  disable <account> <budget id>

A budget blocks the runs that would pass it unless --on-exceed warn is given. A branch budget counts each
branch of the repository on its own, except the default branch. An agent budget counts the runs of the agent
that --agent names, such as claude, copilot, a GitHub App's login or unknown, and without --agent each agent
on its own; with --repository in that repository only. A run that nothing shows an agent for counts in none.`;

const table = (rows: BudgetSummary[]): string => {
  const lines = [['ID', 'SCOPE', 'FOR', 'PERIOD', 'LIMIT', 'USED NOW', 'ON EXCEED', 'STATE']];
  for (const b of rows) {
    const limit = [b.limitUsdMicros === null ? '' : usd(fromMicros(Number(b.limitUsdMicros))), b.limitPushes === null ? '' : `${b.limitPushes} pushes`].filter(Boolean).join(', ');
    const apart = b.scope === 'branch' ? 'each branch' : 'each agent';
    const used = b.usedUsdMicros === null ? apart : `${usd(fromMicros(Number(b.usedUsdMicros)))}, ${b.pushes} pushes`;
    lines.push([b.id, b.scope, b.target, b.period, limit, used, b.onExceed, b.disabled ? 'disabled' : 'active']);
  }
  const widths = lines[0]!.map((_, i) => Math.max(...lines.map((l) => l[i]!.length)));
  return lines.map((l) => l.map((cell, i) => cell.padEnd(widths[i]!)).join('  ').trimEnd()).join('\n');
};

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      scope: { type: 'string' },
      repository: { type: 'string' },
      agent: { type: 'string' },
      period: { type: 'string' },
      usd: { type: 'string' },
      pushes: { type: 'string' },
      'on-exceed': { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  const [command, account, id] = positionals;
  if (values.help || !command || !account || !['list', 'add', 'disable'].includes(command) || (command === 'disable' && !id)) {
    console.error(USAGE);
    return values.help ? 0 : 2;
  }
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) throw new BudgetError('DATABASE_URL is not set.');
  const db = createDb(databaseUrl);
  try {
    if (command === 'add') {
      if (!values.scope || !values.period) throw new BudgetError('add needs --scope and --period.');
      const number = (flag: 'usd' | 'pushes'): number | undefined => {
        const text = values[flag];
        if (text === undefined) return undefined;
        if (!/^\d+(\.\d+)?$/.test(text)) throw new BudgetError(`--${flag} should be a number, not "${text}".`);
        return Number(text);
      };
      const limitUsd = number('usd');
      const limitPushes = number('pushes');
      const budget = await addBudget(db, {
        account,
        scope: parseScope(values.scope),
        ...(values.repository === undefined ? {} : { repository: values.repository }),
        ...(values.agent === undefined ? {} : { agent: values.agent }),
        period: parsePeriod(values.period),
        onExceed: parseOnExceed(values['on-exceed'] ?? 'block'),
        ...(limitUsd === undefined ? {} : { limitUsd }),
        ...(limitPushes === undefined ? {} : { limitPushes }),
      });
      console.log(table([budget]));
    } else if (command === 'disable') {
      await disableBudget(db, account, id!);
      console.log(`Budget ${id} no longer applies.`);
    } else {
      const budgets = await listBudgets(db, account);
      console.log(budgets.length ? table(budgets) : `${account} has no budgets.`);
    }
    return 0;
  } finally {
    await db.$disconnect();
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof BudgetError) && !(error instanceof TypeError && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS'))) throw error;
  console.error(error.message);
  process.exitCode = 2;
}
