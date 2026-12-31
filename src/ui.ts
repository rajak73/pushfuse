import { styleText } from 'node:util';

type Style = Parameters<typeof styleText>[0];
const colour = process.env.FORCE_COLOR ? process.env.FORCE_COLOR !== '0' : !process.env.NO_COLOR && process.stdout.isTTY === true;

export const paint = (style: Style, text: string): string => (colour ? styleText(style, text, { validateStream: false }) : text);
export const bold = (s: string): string => paint('bold', s);
export const dim = (s: string): string => paint('dim', s);
export const red = (s: string): string => paint(['bold', 'red'], s);
export const yellow = (s: string): string => paint('yellow', s);
export const green = (s: string): string => paint('green', s);

/** What to type to run this again. npx runs a command without installing it, so the short name would not be found. */
export const SELF = process.env.npm_command === 'exec' ? 'npx github:rajak73/pushfuse' : 'pushfuse';

/** Left-align the first column and right-align the rest. */
export function table(rows: string[][]): string {
  const widths = (rows[0] ?? []).map((_, c) => Math.max(...rows.map((r) => (r[c] ?? '').length)));
  return rows.map((r) => `  ${r.map((cell, c) => (c ? cell.padStart(widths[c]!) : cell.padEnd(widths[c]!))).join('   ')}`).join('\n');
}

export const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
