// reconcile: the run history next to GitHub's billing usage report, day by day.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { PRICE_LIST } from '@pushfuse/core/pricing';
import type { Job, Run } from '../src/github.ts';
import { type UsageRow, lastFullDays, monthsOf, readUsage, reconcile } from '../src/reconcile.ts';
import { type Route, cli, fakeGitHub, makeJob, makeRun, routes, tempDir } from './helpers.ts';

const DAY = 86_400_000;
const iso = (ms: number): string => new Date(ms).toISOString();
const hours = (n: number): number => n * 3_600_000;

test('the period is whole UTC days before today, asked for a month at a time', () => {
  const morning = Date.UTC(2027, 0, 2, 5, 30);
  const period = lastFullDays(3, morning);
  assert.deepEqual(period, { days: ['2026-12-30', '2026-12-31', '2027-01-01'], since: Date.UTC(2026, 11, 30) });
  // Midnight starts a day that is still coming in, so it is left out.
  assert.deepEqual(lastFullDays(3, Date.UTC(2027, 0, 2)), period);
  assert.deepEqual(monthsOf(period), [{ year: 2026, month: 12 }, { year: 2027, month: 1 }]);
  assert.deepEqual(monthsOf(lastFullDays(1, morning)), [{ year: 2027, month: 1 }]);
});

const item = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  date: '2027-01-01T00:00:00Z',
  product: 'actions',
  sku: 'actions_linux',
  quantity: 10,
  unitType: 'Minutes',
  pricePerUnit: 0.006,
  grossAmount: 0.06,
  discountAmount: 0.06,
  netAmount: 0,
  repositoryName: 'me/app',
  ...extra,
});

test("GitHub's report is read row by row, and a row it cannot read is counted, not guessed at", () => {
  const { rows, unreadable } = readUsage({
    usageItems: [
      item(),
      item({ date: '2027-01-01', repositoryName: null }),
      item({ repositoryName: undefined }),
      item({ date: 'yesterday' }),
      item({ quantity: '10' }),
      item({ netAmount: Number.NaN }),
      item({ repositoryName: { name: 'app' } }),
      null,
    ],
  });
  assert.equal(unreadable, 5);
  assert.deepEqual(rows[0], { day: '2027-01-01', product: 'actions', sku: 'actions_linux', quantity: 10, unitType: 'Minutes', gross: 0.06, net: 0, repository: 'me/app' });
  assert.deepEqual(rows.slice(1).map((r) => r.repository), ['', '']);
  assert.throws(() => readUsage({ usage: [] }), /no usageItems list/);
  assert.throws(() => readUsage(null), /no usageItems list/);
});

const row = (day: string, extra: Partial<UsageRow> = {}): UsageRow => ({
  day, product: 'actions', sku: 'actions_linux', quantity: 0, unitType: 'Minutes', gross: 0, net: 0, repository: 'me/app', ...extra,
});

test('a job counts on the UTC day it finished, once it has finished', () => {
  const period = lastFullDays(2, Date.UTC(2027, 0, 2, 6));
  const job = (from: number, to: number | null, extra: Partial<Job> = {}): Job =>
    makeJob(0, 0, { started_at: iso(from), completed_at: to === null ? null : iso(to), ...extra });
  const run = makeRun(1, 0);
  const history = [{
    run,
    jobs: [
      // From before the period to its first day.
      job(Date.UTC(2026, 11, 30, 23, 55), Date.UTC(2026, 11, 31, 0, 5)),
      job(Date.UTC(2027, 0, 1, 10), Date.UTC(2027, 0, 1, 10, 4, 30), { labels: ['macos-latest'] }),
      job(Date.UTC(2027, 0, 1, 11), Date.UTC(2027, 0, 1, 11, 2), { labels: ['my-runner'] }),
      job(Date.UTC(2027, 0, 1, 12), Date.UTC(2027, 0, 1, 12, 30), { labels: ['self-hosted'] }),
      // Finished today, or not at all.
      job(Date.UTC(2027, 0, 1, 23, 50), Date.UTC(2027, 0, 2, 0, 10)),
      job(Date.UTC(2027, 0, 1, 23), null, { status: 'in_progress' }),
    ],
  }];
  const usage = { rows: [] as UsageRow[], unreadable: 0 };
  const r = reconcile(history, usage, { repository: 'me/app', account: { login: 'me', organization: false }, period, publicRepo: false });
  assert.deepEqual(r.days.map((d) => [d.day, d.measured.minutes]), [['2026-12-31', 10], ['2027-01-01', 7]]);
  assert.ok(Math.abs(r.total.measured.usd - (10 * 0.006 + 5 * 0.062 + 2 * 0.006)) < 1e-9);
  assert.deepEqual(r.guessed, ['my-runner']);

  // A public repository pays nothing for standard runners, macOS ones included, but their minutes still count.
  const free = reconcile(history, usage, { repository: 'me/app', account: { login: 'me', organization: false }, period, publicRepo: true });
  assert.equal(free.total.measured.minutes, 17);
  assert.ok(Math.abs(free.total.measured.usd - 2 * 0.006) < 1e-9);
});

test('the invoice counts the Actions minutes of this repository, whichever way the report names it', () => {
  const period = lastFullDays(2, Date.UTC(2027, 0, 2, 6));
  const rows = [
    row('2026-12-31', { quantity: 10, gross: 0.06, net: 0 }),
    row('2027-01-01', { quantity: 3, gross: 0.018, net: 0.018, repository: 'app' }),
    row('2027-01-01', { sku: 'actions_macos', quantity: 5, gross: 0.31, net: 0.31, repository: 'ME/App', product: 'Actions' }),
    row('2027-01-01', { sku: 'actions_storage', unitType: 'GigabyteHours', quantity: 40, gross: 0.5, net: 0.25 }),
    row('2027-01-01', { quantity: 100, gross: 0.6, net: 0.6, repository: 'me/other' }),
    row('2027-01-01', { product: 'packages', sku: 'packages_storage', quantity: 7, gross: 0.7, net: 0.7 }),
    row('2027-01-02', { quantity: 50, gross: 0.3, net: 0.3 }),
    row('2026-12-30', { quantity: 50, gross: 0.3, net: 0.3 }),
  ];
  const r = reconcile([], { rows, unreadable: 2 }, { repository: 'me/app', account: { login: 'me', organization: true }, period, publicRepo: false });
  assert.deepEqual(r.days.map((d) => [d.day, d.invoiced.minutes, d.invoiced.gross, d.invoiced.net]), [
    ['2026-12-31', 10, 0.06, 0],
    ['2027-01-01', 8, 0.018 + 0.31, 0.018 + 0.31],
  ]);
  assert.deepEqual(r.total.invoiced, { minutes: 18, gross: 0.06 + (0.018 + 0.31), net: 0 + (0.018 + 0.31) });
  assert.deepEqual(r.other, { gross: 0.5, net: 0.25 });
  assert.equal(r.accountMinutes.minutes, 118);
  assert.equal(r.byRepository, true);
  assert.equal(r.unreadable, 2);

  const unnamed = rows.map((x) => ({ ...x, repository: '' }));
  assert.equal(reconcile([], { rows: unnamed, unreadable: 0 }, { repository: 'me/app', account: { login: 'me', organization: true }, period, publicRepo: false }).byRepository, false);
});

// The command line reads the clock, and the fake GitHub is built from it a moment before.

/** Keep the test and the command line on the same side of midnight UTC. */
async function clearOfMidnight(): Promise<number> {
  const left = DAY - (Date.now() % DAY);
  if (left < 15_000) await new Promise((r) => setTimeout(r, left + 100));
  return Date.now();
}

interface Billing {
  owner?: { login: string; type: string };
  /** The usage rows, filtered by the month asked for, as GitHub does. */
  items?: Record<string, unknown>[];
  /** Replaces the usage report. */
  reply?: Route;
}

/** me/app, with runs and jobs, and the billing usage report of its owner. */
async function reconcileCli(t: TestContext, args: string[], runs: Run[], jobs: Record<number, Job[]>, billing: Billing = {}) {
  const owner = billing.owner ?? { login: 'me', type: 'Organization' };
  /** The billing report requests, and the `created` filter of each run list request. */
  const asked: string[] = [];
  const created: string[] = [];
  const more: Route = (url, method) => {
    if (url.pathname === '/repos/me/app') return { body: { private: true, owner } };
    if (url.pathname === '/repos/me/app/actions/runs') created.push(url.searchParams.get('created') ?? '');
    if (!url.pathname.endsWith('/settings/billing/usage')) return undefined;
    asked.push(`${url.pathname}?${url.searchParams}`);
    const replaced = billing.reply?.(url, method);
    if (replaced) return replaced;
    const month = `${url.searchParams.get('year')}-${url.searchParams.get('month')!.padStart(2, '0')}`;
    return { body: { usageItems: (billing.items ?? []).filter((i) => String(i.date).startsWith(month)) } };
  };
  const { url, calls } = await fakeGitHub(t, routes(runs, jobs, more));
  const result = await cli(['reconcile', '--repo', 'me/app', ...args], tempDir(t), { GITHUB_API_URL: url, GITHUB_TOKEN: 't' });
  return { ...result, calls, asked, created };
}

/** Two whole days: a run on each, one job that ran past midnight into the second, and some that do not count. */
function twoDays(now: number) {
  const today = Math.floor(now / DAY) * DAY;
  const [first, second] = [today - 2 * DAY, today - DAY];
  const day = (ms: number): string => iso(ms).slice(0, 10);
  const job = (from: number, minutes: number, extra: Partial<Job> = {}): Job =>
    makeJob(0, 0, { started_at: iso(from), completed_at: iso(from + minutes * 60_000), ...extra });
  const runs = [
    makeRun(1, 0, { created_at: iso(first + hours(8)) }),
    makeRun(2, 0, { created_at: iso(second - hours(1) / 6), head_branch: 'other' }),
    makeRun(3, 0, { created_at: iso(second + hours(10)), head_branch: 'third' }),
    makeRun(4, 0, { created_at: iso(today), head_branch: 'fourth' }),
  ];
  const jobs = {
    1: [job(first + hours(8), 4)],
    2: [job(second - hours(1) / 6, 20)],
    3: [job(second + hours(10), 9.5), job(second + hours(11), 5, { labels: ['macos-latest'] }), makeJob(0, 0, { started_at: iso(second + hours(12)), completed_at: null, status: 'in_progress' })],
    4: [job(today, 1)],
  };
  // Measured: 4 minutes ($0.024) on the first day, 20 + 10 + 5 minutes ($0.49) on the second.
  const items = [
    item({ date: `${day(first)}T00:00:00Z`, quantity: 4, grossAmount: 0.024, netAmount: 0 }),
    item({ date: `${day(second)}T00:00:00Z`, quantity: 30, grossAmount: 0.18, netAmount: 0.18, repositoryName: 'app' }),
    item({ date: `${day(second)}T00:00:00Z`, sku: 'actions_macos', quantity: 5, grossAmount: 0.31, netAmount: 0.31 }),
    item({ date: `${day(second)}T00:00:00Z`, sku: 'actions_storage', unitType: 'GigabyteHours', quantity: 40, grossAmount: 0.5, netAmount: 0.5 }),
    item({ date: `${day(second)}T00:00:00Z`, quantity: 100, grossAmount: 0.6, netAmount: 0.6, repositoryName: 'me/other' }),
    item({ date: `${day(today)}T00:00:00Z`, quantity: 50, grossAmount: 0.3, netAmount: 0.3 }),
    item({ date: `${day(second)}T00:00:00Z`, quantity: '4' }),
  ];
  return { runs, jobs, items, from: day(first), to: day(second) };
}

test('reconcile puts the run history next to the invoice, day by day', async (t) => {
  const { runs, jobs, items, from, to } = twoDays(await clearOfMidnight());
  const r = await reconcileCli(t, ['--days', '2'], runs, jobs, { items });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.calls.includes('GET /organizations/me/settings/billing/usage'), r.calls.join('\n'));
  assert.ok(r.calls.indexOf('GET /organizations/me/settings/billing/usage') < r.calls.indexOf('GET /repos/me/app/actions/runs'), 'the report is read first');
  assert.match(r.out, new RegExp(`me/app, ${from} to ${to}, in UTC days`));
  // A job can run for 6 hours on GitHub's runners, so runs created that long before the first day are read too.
  const runsFrom = iso(Date.parse(`${from}T00:00:00Z`) - hours(6));
  assert.deepEqual([...new Set(r.created)], [`>=${runsFrom.slice(0, 19)}Z`]);
  assert.match(r.out, new RegExp(`  ${from} +4 min {2}\\$0\\.02 +4 min {2}\\$0\\.02 +\\$0\\.00\\n`));
  assert.match(r.out, new RegExp(`  ${to} +35 min {2}\\$0\\.49 +35 min {2}\\$0\\.49 +\\$0\\.49\\n`));
  assert.match(r.out, /  Total +39 min {2}\$0\.51 +39 min {2}\$0\.51 +\$0\.49\n/);
  assert.match(r.out, /The run history and the invoice agree\./);
  assert.match(r.out, /Storage and other Actions usage of me\/app, which job times can't show: \$0\.50 at list price, \$0\.50 charged\./);
  assert.match(r.out, /All Actions minutes of me in these days: \$1\.11 at list price, \$1\.09 charged\./);
  assert.match(r.out, /GitHub's report had 1 row that pushfuse could not read, left out of the totals\./);
  assert.match(r.out, /Dollars are measured: .* A job counts on the UTC day it finished\./);
  assert.match(r.out, /Invoiced dollars come from GitHub's billing usage report\./);

  const json = await reconcileCli(t, ['--days', '2', '--json'], runs, jobs, { items });
  const out = JSON.parse(json.out);
  assert.deepEqual([out.repository, out.from, out.to, out.runsFrom, out.publicRepo, out.historyCut], ['me/app', from, to, runsFrom, false, false]);
  assert.deepEqual(out.account, { login: 'me', organization: true });
  assert.deepEqual(out.sources, { measured: { source: 'measured', prices: PRICE_LIST.version }, invoiced: { source: 'invoiced' } });
  assert.deepEqual(out.days.map((d: { day: string }) => d.day), [from, to]);
  assert.equal(out.total.measured.minutes, 39);
  assert.equal(out.total.invoiced.minutes, 39);
  assert.equal(Math.round(out.total.measured.usd * 1000), 514);
  assert.equal(Math.round(out.total.invoiced.gross * 1000), 514);
  assert.equal(out.unreadable, 1);
});

test('reconcile says where the two differ', async (t) => {
  const { runs, jobs, items } = twoDays(await clearOfMidnight());
  const at = (i: number, extra: Record<string, unknown>): Record<string, unknown>[] => items.map((x, n) => (n === i ? { ...x, ...extra } : x));

  const price = await reconcileCli(t, ['--days', '2'], runs, jobs, { items: at(1, { grossAmount: 0.24 }) });
  assert.match(price.out, new RegExp(`The minutes agree, so the \\$0\\.06 between them is in the price per minute, from the price list of ${PRICE_LIST.version}\\.`));

  const more = await reconcileCli(t, ['--days', '2'], runs, jobs, { items: at(1, { quantity: 40, grossAmount: 0.24 }) });
  assert.match(more.out, /GitHub invoiced \$0\.06 more than the run history shows\. The history has no runs created before \d{4}-\d\d-\d\d 18:00 UTC or runs deleted since\.\n/);

  const less = await reconcileCli(t, ['--days', '2'], runs, jobs, { items: items.filter((_, n) => n !== 2) });
  assert.match(less.out, /The run history shows \$0\.31 more than GitHub invoiced\./);

  const unnamed = await reconcileCli(t, ['--days', '2'], runs, jobs, { items: items.map((x) => ({ ...x, repositoryName: undefined })) });
  assert.equal(unnamed.code, 0, unnamed.err);
  assert.match(unnamed.out, /GitHub's billing report for me names no repository, so none of it can be matched to me\/app\./);
  assert.match(unnamed.out, /All Actions minutes of me in these days: \$1\.11 at list price/);
  assert.doesNotMatch(unnamed.out, /Total/);
});

test("a personal account's report is asked for under /users, a month at a time", async (t) => {
  const now = await clearOfMidnight();
  const r = await reconcileCli(t, ['--days', '31'], [], {}, { owner: { login: 'me', type: 'User' } });
  assert.equal(r.code, 0, r.err);
  const months = monthsOf(lastFullDays(31, now)).map(({ year, month }) => `/users/me/settings/billing/usage?year=${year}&month=${month}`);
  assert.deepEqual(r.asked, months);
});

test('a refused report says who can read it, and stops before the run history', async (t) => {
  const scoped: Route = () => ({ status: 404, headers: { 'x-accepted-oauth-scopes': 'user' }, body: { message: 'Not Found' } });
  const user = await reconcileCli(t, [], [], {}, { owner: { login: 'me', type: 'User' }, reply: scoped });
  assert.equal(user.code, 2);
  assert.equal(
    user.err,
    "pushfuse: GitHub would not show the billing usage of me (it answered 404). It shows it only to me, with a classic token: fine-grained tokens don't work here." +
      ' GitHub accepts a token with the "user" scope. With the gh CLI: gh auth refresh -h github.com -s user\n',
  );
  assert.equal(user.calls.some((c) => c.includes('/actions/')), false);

  const org = await reconcileCli(t, [], [], {}, { reply: () => ({ status: 403, body: { message: 'Must have admin rights' } }) });
  assert.equal(org.code, 2);
  assert.match(org.err, /It shows it only to an owner or billing manager of me, with a classic token/);
  assert.doesNotMatch(org.err, /gh auth refresh/);

  const broken = await reconcileCli(t, [], [], {}, { reply: () => ({ body: { usage: [] } }) });
  assert.equal(broken.code, 2);
  assert.match(broken.err, /GitHub's billing report has no usageItems list/);
});

test('reconcile takes whole days, up to a month', async (t) => {
  for (const days of ['0', '32', '1.5', 'x']) {
    const r = await reconcileCli(t, ['--days', days], [], {});
    assert.equal(r.code, 2, days);
    assert.match(r.err, /--days should be/, days);
    assert.deepEqual(r.calls, [], days);
  }
});
