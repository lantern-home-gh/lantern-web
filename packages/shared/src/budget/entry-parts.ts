// entry-parts.ts: a transaction's parts as one budget sees them, pure: read from the wire with the older one-share
// shape as a fallback, the budget's shares across them, and a merchant's proportions turned into amounts.

// A bill across categories is one transaction with a part per category (#1828, docs/decisions/1826-merchants.md, "A
// bill across categories"). Shared, so the server's legacy `share` and the browser's offline overlay agree.

import type { BudgetEntry, BudgetEntryPart } from "../api/budget";

type Share = BudgetEntry["share"];

/**
 * A transaction's parts: as the wire gives them, or, for one from before parts (a server or a queued write from an
 * older release), the one part its `share` and `split` describe.
 *
 * @param entry - The transaction.
 * @returns Its parts, in the bill's order.
 */
export function entryParts(
  entry: Pick<BudgetEntry, "parts" | "share" | "split" | "amount">,
): BudgetEntryPart[] {
  if (entry.parts !== undefined && entry.parts.length > 0) return entry.parts;
  return [
    {
      id: entry.share.id,
      categoryId: entry.share.categoryId,
      amount: entry.amount,
      share: entry.share,
      split: entry.split,
    },
  ];
}

/**
 * The budget's shares of a transaction, one per part it has a share of.
 *
 * @param entry - The transaction, as that budget reads it.
 * @returns The shares, in the bill's order.
 */
export function budgetShares(
  entry: Pick<BudgetEntry, "parts" | "share" | "split" | "amount">,
): Share[] {
  return entryParts(entry).flatMap((part) => (part.share === null ? [] : [part.share]));
}

/**
 * The budget's whole share across a bill's parts, as the wire's older `share` field gives it: their amounts added up,
 * filed under the largest one's category, and named by its id.
 *
 * @param shares - The budget's shares of the parts.
 * @returns The whole share, or null for none.
 */
export function wholeShare(shares: readonly Share[]): Share | null {
  let largest: Share | null = null;
  let amount = 0;
  for (const share of shares) {
    amount += share.amount;
    if (largest === null || Math.abs(share.amount) > Math.abs(largest.amount)) largest = share;
  }
  return largest === null ? null : { ...largest, amount };
}

/**
 * A merchant's proportions over a bill's total (BUD-9): each part its share of the total, cut toward zero, and the odd
 * cents left over in the largest proportion's part, the first of equals, as SPEC BUD-9 says.
 *
 * @param total - The bill's total, in minor units, either sign.
 * @param proportions - The categories and their basis points, adding up to 10,000.
 * @returns Each category's amount, in the proportions' order, adding up to the total; none for no proportions.
 */
export function proportionAmounts(
  total: number,
  proportions: readonly { readonly categoryId: string; readonly share: number }[],
): { categoryId: string; amount: number }[] {
  const amounts = proportions.map((part) => ({
    categoryId: part.categoryId,
    amount: Math.trunc((total * part.share) / 10_000),
  }));
  let largest = -1;
  for (const [index, part] of proportions.entries()) {
    if (largest === -1 || part.share > (proportions[largest]?.share ?? 0)) largest = index;
  }
  const left = total - amounts.reduce((sum, part) => sum + part.amount, 0);
  const into = amounts[largest];
  if (into !== undefined) into.amount += left;
  return amounts;
}
