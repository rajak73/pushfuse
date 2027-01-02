import type { Period } from '@pushfuse/core/api';

/** The start of the calendar hour, day or month, in UTC, that `at` falls in. */
export function windowStart(period: Period, at: Date): Date {
  const y = at.getUTCFullYear();
  const m = at.getUTCMonth();
  if (period === 'month') return new Date(Date.UTC(y, m, 1));
  if (period === 'day') return new Date(Date.UTC(y, m, at.getUTCDate()));
  return new Date(Date.UTC(y, m, at.getUTCDate(), at.getUTCHours()));
}

const ADJECTIVE: Record<Period, string> = { hour: 'hourly', day: 'daily', month: 'monthly' };
export const periodAdjective = (period: Period): string => ADJECTIVE[period];
