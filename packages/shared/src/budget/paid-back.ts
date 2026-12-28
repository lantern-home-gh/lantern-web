// paid-back.ts: incomes tied to the expenses they pay back: which ties may be made, and how much each takes out of the
// totals.

// BUD-10 (#1891, #1892, #1991; docs/decisions/1890-paid-back.md, 1990-paid-back-several.md). Ties are many to many,
// but every tie has an end with no other tie (`tieAllowed`), so one income pays back several expenses or several
// incomes pay back one expense, never a chain. The tied amounts are never stored: they're worked out when read, from
// the totals as they are, so changing one, or an expense's split, changes them. Ties at the same transaction take from
// it in the order they were made (`allocateTies`). The server's month and year reads, the offline overlay, and Home's
// pace line all net through here, so they agree: a transaction's tied amounts come off the payer's own shares of it,
// spread over a bill's parts in proportion, and the listings keep the full amounts.

import type { BudgetEntry, BudgetTie } from "../api/budget";
import { budgetShares } from "./entry-parts";

/**
 * How much of an income pays back its expense: the smaller of the income and the adult's own share of the expense,
 * and nothing for a total that isn't above zero (a refund, or an income turned negative).
 *
 * @param income - The income's total, in minor units.
 * @param ownShare - The adult's own share of the expense, across its parts, in minor units.
 * @returns The tied amount, in minor units; what's left of the income beyond it still counts as income.
 */
export function tiedAmount(income: bigint, ownShare: bigint): bigint {
  if (income <= 0n || ownShare <= 0n) return 0n;
  return income < ownShare ? income : ownShare;
}

/** A tie as the amounts are worked out from it: its id and its two sides. */
export interface TieLink {
  readonly id: string;
  readonly incomeId: string;
  readonly expenseId: string;
}

/**
 * How much each tie takes out of the totals: the ties in the order they were made, each the smaller of what's left of
 * its income and of its expense, so a 100 income tied to a 60 expense and then a 70 one pays back 60 and 40.
 *
 * NOTE: taking the ties in the order made, rather than by date, means tying an older transaction later never moves
 * the amounts already shown on the others, and the offline overlay, which appends a waiting tie, agrees with the
 * server.
 *
 * @param ties - The ties, in the order they were made; every tie touching a transaction with several ties must be here,
 *   or what's left of it is overstated.
 * @param brings - What each side brings, by transaction: an income's total, or the payer's own share of an expense,
 *   in minor units. A missing or negative one brings nothing.
 * @returns Each tie's amount, by its id, in minor units.
 */
export function allocateTies(
  ties: readonly TieLink[],
  brings: ReadonlyMap<string, bigint>,
): Map<string, bigint> {
  const left = new Map<string, bigint>();
  const leftOf = (id: string) => left.get(id) ?? brings.get(id) ?? 0n;
  const amounts = new Map<string, bigint>();
  for (const tie of ties) {
    const income = leftOf(tie.incomeId);
    const expense = leftOf(tie.expenseId);
    const amount = tiedAmount(income, expense);
    amounts.set(tie.id, amount);
    left.set(tie.incomeId, income - amount);
    left.set(tie.expenseId, expense - amount);
  }
  return amounts;
}

/**
 * Whether an income and an expense may be tied, given the ties already made: every tie keeps an end with no other
 * tie. So either side may already have ties, but not both, and a side that has ties must be the one with several, not
 * one of several another has.
 *
 * NOTE: the shape keeps a tie's amount within reach of a read: it depends only on the ties at the one transaction
 * with several, never on a chain of them, which could run back years (docs/decisions/1990-paid-back-several.md).
 *
 * @param ties - The ties already made at both sides and at the transactions they're tied to.
 * @param incomeId - The income.
 * @param expenseId - The expense.
 * @returns True when the tie keeps the shape; a tie already made is the caller's to treat as a replay.
 */
export function tieAllowed(ties: readonly TieLink[], incomeId: string, expenseId: string): boolean {
  const partners = new Map<string, string[]>();
  for (const tie of ties) {
    partners.set(tie.incomeId, [...(partners.get(tie.incomeId) ?? []), tie.expenseId]);
    partners.set(tie.expenseId, [...(partners.get(tie.expenseId) ?? []), tie.incomeId]);
  }
  const of = (id: string) => partners.get(id) ?? [];
  const alone = (id: string) => of(id).length === 1;
  return (
    (of(incomeId).length === 0 || of(expenseId).length === 0) &&
    of(incomeId).every(alone) &&
    of(expenseId).every(alone)
  );
}

/**
 * The expenses an income pays back, in the order tied, for a transaction read before many-to-many too.
 *
 * @param entry - The transaction.
 * @returns Its ties as an income; empty for an expense or an untied income.
 */
export function paysBackTies(entry: BudgetEntry): readonly BudgetTie[] {
  return entry.paysBackTies ?? (entry.paysBack == null ? [] : [entry.paysBack]);
}

/**
 * The incomes paying an expense back, in the order tied, for a transaction read before many-to-many too.
 *
 * @param entry - The transaction.
 * @returns Its ties as an expense; empty for an income or an untied expense.
 */
export function paidBackByTies(entry: BudgetEntry): readonly BudgetTie[] {
  return entry.paidBackByTies ?? (entry.paidBackBy == null ? [] : [entry.paidBackBy]);
}

/**
 * Every tie of a transaction, whichever side it is.
 *
 * @param entry - The transaction.
 * @returns Its ties.
 */
export function entryTies(entry: BudgetEntry): readonly BudgetTie[] {
  return [...paysBackTies(entry), ...paidBackByTies(entry)];
}

/**
 * Whether a transaction's tie shows to the budget it's read in: only the adult who paid it, whose budget holds both
 * sides. Another adult with a share of the expense reads it in their own budget, where the income isn't, so it says
 * nothing of it there.
 *
 * @param budgetOwner - The adult whose budget it's read in.
 * @param payer - The adult who paid it.
 * @returns True when the tie shows.
 */
export function tieShows(budgetOwner: string, payer: string): boolean {
  return budgetOwner === payer;
}

/**
 * How much of the tied amount comes off each of the payer's own shares of one side: in proportion to the shares, the
 * odd minor units on the largest, as a merchant's proportions split a total; never more than the shares hold.
 *
 * @param amounts - The payer's own shares of the transaction, a share per part, in minor units.
 * @param tied - The tied amount, in minor units.
 * @returns What comes off each share, in the same order, adding up to the tied amount (or the shares' total).
 */
export function allocateTied(amounts: readonly bigint[], tied: bigint): bigint[] {
  const total = amounts.reduce((sum, amount) => sum + (amount > 0n ? amount : 0n), 0n);
  if (tied <= 0n || total <= 0n) return amounts.map(() => 0n);
  const taken = tied < total ? tied : total;
  const cuts = amounts.map((amount) => (amount > 0n ? (taken * amount) / total : 0n));
  const left = taken - cuts.reduce((sum, cut) => sum + cut, 0n);
  let largest = 0;
  amounts.forEach((amount, index) => {
    if (amount > (amounts[largest] ?? 0n)) largest = index;
  });
  cuts[largest] = (cuts[largest] ?? 0n) + left;
  return cuts;
}

/**
 * A transaction's shares in the budget it was read in, netted by its ties: each share less its part of the tied
 * amounts. Ties are only on a transaction read in its payer's own budget (`tieShows`), whose shares are the payer's
 * own, so another adult's share of a split is never netted.
 *
 * @param entry - The transaction, as read in a budget, with its ties.
 * @returns Its shares in that budget, each with its netted amount.
 */
export function nettedShares(entry: BudgetEntry): ReturnType<typeof budgetShares> {
  const shares = budgetShares(entry);
  const tied = entryTies(entry).reduce((sum, tie) => sum + BigInt(tie.amount), 0n);
  if (tied === 0n) return shares;
  const cuts = allocateTied(
    shares.map((share) => BigInt(share.amount)),
    tied,
  );
  return shares.map((share, index) => ({
    ...share,
    amount: share.amount - Number(cuts[index] ?? 0n),
  }));
}
