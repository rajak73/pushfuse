import { type Bill, billJob } from '@pushfuse/core/billing';
import { priceRunner } from '@pushfuse/core/pricing';
import type { Account } from './github.ts';
import type { RunWithJobs } from './report.ts';

const DAY = 86_400_000;
/** GitHub's billing report is per day, and a month of runs is already near the 1,000 that GitHub lists. */
export const MAX_RECONCILE_DAYS = 31;
/** GitHub stops a job on its own runners after 6 hours, so a run created that long before a day can still finish in it. */
export const LONGEST_JOB_MS = 6 * 3_600_000;

/** Whole UTC days, oldest first, as GitHub's billing report counts them. */
export interface Period {
  days: string[];
  /** The start of the first day, in milliseconds since 1970. */
  since: number;
}

const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The `count` whole days before today. Today is left out, because its usage is still coming in. */
export function lastFullDays(count: number, now: number): Period {
  const today = Math.floor(now / DAY) * DAY;
  return { days: Array.from({ length: count }, (_, i) => dayOf(today - (count - i) * DAY)), since: today - count * DAY };
}

/** The report is asked for a month at a time. */
export function monthsOf(period: Period): { year: number; month: number }[] {
  const months = new Set(period.days.map((d) => d.slice(0, 7)));
  return [...months].map((m) => ({ year: Number(m.slice(0, 4)), month: Number(m.slice(5, 7)) }));
}

/** A row of GitHub's billing usage report, as far as pushfuse reads it. */
export interface UsageRow {
  day: string;
  product: string;
  sku: string;
  quantity: number;
  unitType: string;
  /** At list price, in USD. */
  gross: number;
  /** After the usage the plan includes and any discount. What GitHub charges. */
  net: number;
  /** Empty for usage that belongs to no repository. */
  repository: string;
}

const isText = (v: unknown): v is string => typeof v === 'string';
const isAmount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Read the report. A row that lacks a field or has a date we cannot read is counted and left out, so that a
 * change in GitHub's format shows up as a number in the output instead of as a wrong total.
 */
export function readUsage(body: unknown): { rows: UsageRow[]; unreadable: number } {
  const items = (body as { usageItems?: unknown } | null)?.usageItems;
  if (!Array.isArray(items)) throw new Error("GitHub's billing report has no usageItems list, so pushfuse cannot read it");
  const rows: UsageRow[] = [];
  let unreadable = 0;
  for (const item of items as Record<string, unknown>[]) {
    const { date, product, sku, quantity, unitType, grossAmount, netAmount, repositoryName } = item ?? {};
    const day = isText(date) ? /^\d{4}-\d{2}-\d{2}/.exec(date)?.[0] : undefined;
    const ok = day && isText(product) && isText(sku) && isText(unitType) && isAmount(quantity) && isAmount(grossAmount) && isAmount(netAmount);
    if (!ok || (repositoryName !== undefined && repositoryName !== null && !isText(repositoryName))) {
      unreadable++;
      continue;
    }
    rows.push({ day, product, sku, quantity, unitType, gross: grossAmount, net: netAmount, repository: repositoryName ?? '' });
  }
  return { rows, unreadable };
}

export interface Invoiced {
  minutes: number;
  gross: number;
  net: number;
}

export interface DayLine {
  day: string;
  measured: Bill;
  invoiced: Invoiced;
}

export interface Reconciliation {
  repository: string;
  account: Account;
  days: DayLine[];
  total: { measured: Bill; invoiced: Invoiced };
  /** This repository's Actions usage that is not minutes, such as storage, which job times cannot show. */
  other: { gross: number; net: number };
  /** The Actions minutes of every repository of the account, for scale. */
  accountMinutes: Invoiced;
  /** False when no Actions row names a repository, so nothing can be matched to this one. */
  byRepository: boolean;
  unreadable: number;
  /** Runner labels not on the price list, so their measured price is a guess. */
  guessed: string[];
}

const none = (): Invoiced => ({ minutes: 0, gross: 0, net: 0 });
const isActions = (r: UsageRow): boolean => r.product.toLowerCase() === 'actions';
const isMinutes = (r: UsageRow): boolean => /minute/i.test(r.unitType);

/**
 * Put what the run history shows next to what GitHub invoiced, day by day. A job counts on the UTC day it
 * finished, and only finished jobs count, as only they are billed in full.
 */
export function reconcile(
  history: RunWithJobs[],
  usage: { rows: UsageRow[]; unreadable: number },
  o: { repository: string; account: Account; period: Period; publicRepo: boolean },
): Reconciliation {
  const lines = new Map(o.period.days.map((day) => [day, { day, measured: { minutes: 0, usd: 0 }, invoiced: none() }]));
  const guessed = new Set<string>();
  for (const { jobs } of history) {
    for (const job of jobs) {
      // GitHub gives a job an end time only once it has finished.
      if (!job.completed_at) continue;
      const finished = Date.parse(job.completed_at);
      const line = lines.get(dayOf(finished));
      if (!line) continue;
      const bill = billJob(job, o.publicRepo, finished);
      line.measured.minutes += bill.minutes;
      line.measured.usd += bill.usd;
      if (bill.minutes > 0 && priceRunner(job.labels).guessed) guessed.add(job.labels.join(', '));
    }
  }

  const slug = o.repository.toLowerCase();
  const name = slug.split('/')[1];
  const mine = (r: UsageRow): boolean => {
    const n = r.repository.toLowerCase();
    return n === slug || n === name;
  };
  const other = { gross: 0, net: 0 };
  const accountMinutes = none();
  const actions = usage.rows.filter((r) => isActions(r) && lines.has(r.day));
  for (const r of actions) {
    if (isMinutes(r)) {
      accountMinutes.minutes += r.quantity;
      accountMinutes.gross += r.gross;
      accountMinutes.net += r.net;
    }
    if (!mine(r)) continue;
    if (!isMinutes(r)) {
      other.gross += r.gross;
      other.net += r.net;
      continue;
    }
    const { invoiced } = lines.get(r.day)!;
    invoiced.minutes += r.quantity;
    invoiced.gross += r.gross;
    invoiced.net += r.net;
  }

  const days = [...lines.values()];
  const total = { measured: { minutes: 0, usd: 0 }, invoiced: none() };
  for (const { measured, invoiced } of days) {
    total.measured.minutes += measured.minutes;
    total.measured.usd += measured.usd;
    total.invoiced.minutes += invoiced.minutes;
    total.invoiced.gross += invoiced.gross;
    total.invoiced.net += invoiced.net;
  }
  return {
    repository: o.repository,
    account: o.account,
    days,
    total,
    other,
    accountMinutes,
    byRepository: usage.rows.some((r) => isActions(r) && r.repository !== ''),
    unreadable: usage.unreadable,
    guessed: [...guessed].sort(),
  };
}
