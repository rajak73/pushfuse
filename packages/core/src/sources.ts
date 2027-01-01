import { PRICE_LIST } from './pricing.ts';

/**
 * Where a dollar figure comes from. Every figure pushfuse shows has one of these, and figures from different
 * sources are compared, never added.
 *
 * estimated: the jobs pushfuse expects from the workflow files, at GitHub's list prices.
 * measured: how long the jobs GitHub ran took, at GitHub's list prices.
 * invoiced: what GitHub's billing usage report says it charged.
 */
export type CostSource = 'estimated' | 'measured' | 'invoiced';

/** How a figure was worked out, for JSON and CSV output. Invoiced figures use no price list of ours. */
export interface CostBasis {
  source: CostSource;
  prices?: string;
}

export const basis = (source: CostSource): CostBasis => (source === 'invoiced' ? { source } : { source, prices: PRICE_LIST.version });

const HOW: Record<CostSource, string> = {
  estimated: 'the jobs the workflow files start',
  measured: 'how long the jobs GitHub ran took',
  invoiced: "GitHub's billing usage report",
};

/** The sentence that goes under the figures it describes. */
export function sourceNote(source: CostSource): string {
  if (source === 'invoiced') return `Invoiced dollars come from ${HOW.invoiced}.`;
  return `Dollars are ${source}: ${HOW[source]}, at GitHub's list prices of ${PRICE_LIST.version}, before the usage your plan includes.`;
}
