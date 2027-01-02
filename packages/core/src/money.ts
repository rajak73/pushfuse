/** Dollars for people: "$1,234.50", and "<$0.01" for amounts that would round to nothing. */
export const usd = (n: number): string => (n > 0 && n < 0.01 ? '<$0.01' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

const MICROS = 1_000_000;
/** Dollars as whole millionths, which add up exactly. Stored costs and budgets use these. */
export const toMicros = (dollars: number): number => Math.round(dollars * MICROS);
export const fromMicros = (micros: number): number => micros / MICROS;
