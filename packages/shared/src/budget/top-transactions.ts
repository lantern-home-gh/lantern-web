// top-transactions.ts: each category's largest transactions for a period, by what each counts there, for the
// Sankey's tooltips.

// BUD-6 (#1909). A transaction counts in a category by the shares filed there in the budgets read, netted for paybacks
// (BUD-10), as the figures count it: a bill's Groceries part in Groceries, Jo's half of a split in Jo's budget, both
// halves in the Household view. Only what counts above zero is ranked, so a dinner paid back in full, or a refund,
// isn't one of the largest.

import type { Temporal } from "../temporal";

/** How many transactions a category lists. */
export const TOP_TRANSACTIONS = 5;

/** A transaction as a category counts it. */
export interface TopTransaction {
  readonly entryId: string;
  readonly payee: string | null;
  readonly date: Temporal.PlainDate;
  /** What it counts in the category, in minor units. */
  readonly amount: number;
}

/** A category's largest transactions, and how many more count there. */
export interface CategoryTop {
  readonly categoryId: string;
  readonly entries: TopTransaction[];
  readonly more: number;
}

/** One share's count in a category, as the reads gather them; a transaction may have several in one category. */
export interface CountedShare extends TopTransaction {
  readonly categoryId: string;
}

/**
 * Each category's largest transactions.
 *
 * @param shares - What each share counts, netted; several for one transaction in one category are added up.
 * @param limit - How many each category lists.
 * @returns A category's list for each category with a transaction counting above zero: the largest first, then the
 *   later day, then by id, so the order is the same on every read; and how many more count there.
 */
export function categoryTops(
  shares: readonly CountedShare[],
  limit = TOP_TRANSACTIONS,
): CategoryTop[] {
  const byCategory = new Map<string, Map<string, TopTransaction>>();
  for (const share of shares) {
    const entries = byCategory.get(share.categoryId) ?? new Map<string, TopTransaction>();
    const before = entries.get(share.entryId);
    entries.set(share.entryId, {
      entryId: share.entryId,
      payee: share.payee,
      date: share.date,
      amount: (before?.amount ?? 0) + share.amount,
    });
    byCategory.set(share.categoryId, entries);
  }
  return [...byCategory].flatMap(([categoryId, entries]) => {
    const ranked = [...entries.values()]
      .filter((entry) => entry.amount > 0)
      .toSorted(
        (a, b) =>
          b.amount - a.amount ||
          b.date.toString().localeCompare(a.date.toString()) ||
          a.entryId.localeCompare(b.entryId),
      );
    return ranked.length === 0
      ? []
      : [{ categoryId, entries: ranked.slice(0, limit), more: Math.max(0, ranked.length - limit) }];
  });
}
