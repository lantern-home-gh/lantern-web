// balance-months.ts: a balance between two adults told month by month: what's still owed for each month, and which
// repayments were for it.

// BUD-5 (#2097, docs/decisions/2097-settle-by-month.md). A split belongs to the month it's dated in, and a repayment to
// the month it was made for, whatever day it was paid. A repayment for no month was toward the whole balance: it pays
// off the oldest months first. Nothing here is stored, so changing a split or taking a repayment back moves the months
// with it, and the months' amounts always add up to the balance, but for anything paid beyond every month.

import type { BudgetBalanceItem } from "../api/budget";
import type { Temporal } from "../temporal";

/** One month of a balance, from the reader's side. */
export interface BalanceMonth {
  readonly month: Temporal.PlainYearMonth;
  /** What's still owed for it, in minor units: above zero the other owes the reader, below zero the reader owes them. */
  readonly amount: number;
  /** Its splits and the repayments made for it, in the balance's order (newest first). */
  readonly items: readonly BudgetBalanceItem[];
  /** What repayments toward the whole balance took off it, signed as an item's amount is; zero for nothing. */
  readonly fromWhole: number;
}

/** A balance by month. */
export interface BalanceByMonth {
  /** The months with a split or a repayment, newest first. */
  readonly months: readonly BalanceMonth[];
  /** The repayments toward the whole balance, in the balance's order. */
  readonly whole: readonly BudgetBalanceItem[];
}

/**
 * Tells a balance month by month.
 *
 * @param items - The splits and repayments behind the balance. One from before repayments had months names none, and
 *   counts toward the whole balance.
 * @returns The months, and the repayments that were for no one month.
 */
export function balanceByMonth(items: readonly BudgetBalanceItem[]): BalanceByMonth {
  const byMonth = new Map<string, { month: Temporal.PlainYearMonth; items: BudgetBalanceItem[] }>();
  const whole: BudgetBalanceItem[] = [];
  for (const item of items) {
    const month = item.kind === "split" ? item.date.toPlainYearMonth() : (item.month ?? null);
    if (month === null) {
      whole.push(item);
      continue;
    }
    const key = month.toString();
    const entry = byMonth.get(key) ?? { month, items: [] };
    entry.items.push(item);
    byMonth.set(key, entry);
  }
  // YYYY-MM sorts as text, oldest first, the order repayments toward the whole balance pay the months off in.
  const months = [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, entry]) => ({ ...entry, owed: total(entry.items) }));
  const left = payOff(
    months.map((entry) => entry.owed),
    whole.length === 0 ? null : -total(whole),
  );
  return {
    months: months
      .map(({ month, items: own, owed }, index) => {
        const amount = left[index] ?? owed;
        return { month, amount, items: own, fromWhole: amount - owed };
      })
      .reverse(),
    whole,
  };
}

/**
 * What's left of each month once the repayments toward the whole balance have paid the oldest off.
 *
 * NOTE: a repayment toward the whole balance is made against what the months come to together, so months owed in
 * opposite directions offset each other under it: with 100 owed one way and then 30 the other, the 70 that settles the
 * balance settles both. So it covers every month up to the last one whose running total it reaches, and what's over
 * goes toward the month after. Paying the balance in full always leaves every month settled.
 *
 * @param owed - What each month comes to after its own repayments, oldest first, signed as a balance is.
 * @param paid - What the repayments toward the whole balance come to, above zero when the other paid the reader, or
 *   null without any. Zero, when they went both ways and cancel out, covers months that come to nothing together.
 * @returns What's still owed for each, in the same order.
 */
function payOff(owed: readonly number[], paid: number | null): number[] {
  if (paid === null) return [...owed];
  let running = 0;
  let covered = 0;
  let over = paid;
  owed.forEach((amount, index) => {
    running += amount;
    const reached = paid === 0 ? running === 0 : running * Math.sign(paid) <= Math.abs(paid);
    if (reached) {
      covered = index + 1;
      over = paid - running;
    }
  });
  return owed.map((amount, index) =>
    index < covered ? 0 : index === covered ? amount - over : amount,
  );
}

/**
 * Adds up items' amounts.
 *
 * @param items - The items.
 * @returns The sum, in minor units.
 */
function total(items: readonly BudgetBalanceItem[]): number {
  return items.reduce((sum, item) => sum + item.amount, 0);
}
