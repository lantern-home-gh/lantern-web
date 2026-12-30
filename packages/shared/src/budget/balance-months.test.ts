// balance-months.test.ts: a balance told by month: repayments for a month, whatever day they were paid, and ones toward
// the whole balance paying off the oldest months first.

import { describe, expect, it } from "vitest";
import type { BudgetBalanceItem } from "../api/budget";
import { Temporal } from "../temporal";
import { balanceByMonth } from "./balance-months";

/**
 * A split on a day.
 *
 * @param date - The day.
 * @param amount - What it adds, above zero for what the other owes.
 * @returns The item.
 */
function split(date: string, amount: number): BudgetBalanceItem {
  return {
    kind: "split",
    id: crypto.randomUUID(),
    date: Temporal.PlainDate.from(date),
    label: "Market",
    amount,
  };
}

/**
 * A repayment on a day.
 *
 * @param date - The day it was paid.
 * @param amount - What it adds: below zero when the other paid the reader.
 * @param month - The month it was for; undefined for one from before repayments had months.
 * @returns The item.
 */
function repayment(date: string, amount: number, month?: string | null): BudgetBalanceItem {
  return {
    ...split(date, amount),
    kind: "settlement",
    label: null,
    ...(month === undefined
      ? {}
      : { month: month === null ? null : Temporal.PlainYearMonth.from(month) }),
  };
}

/**
 * Each month and what's still owed for it.
 *
 * @param items - The balance's items.
 * @returns Pairs, newest first.
 */
function owed(items: readonly BudgetBalanceItem[]) {
  return balanceByMonth(items).months.map(({ month, amount }) => [month.toString(), amount]);
}

describe("BUD-5: a balance by month", () => {
  it("adds splits up by the month they're dated in, newest first", () => {
    expect(
      owed([split("2031-03-08", 100), split("2031-03-01", -30), split("2031-02-28", 50)]),
    ).toEqual([
      ["2031-03", 70],
      ["2031-02", 50],
    ]);
    expect(balanceByMonth([])).toEqual({ months: [], whole: [] });
  });

  it("counts a repayment in the month it was for, not the one it was paid in", () => {
    const february = split("2031-02-10", 50);
    const paid = repayment("2031-03-02", -50, "2031-02");
    const { months, whole } = balanceByMonth([split("2031-03-08", 100), paid, february]);
    expect(months.map(({ amount }) => amount)).toEqual([100, 0]);
    expect(months[1]?.items).toEqual([paid, february]);
    expect(whole).toEqual([]);
  });

  it("shows a month paid too much as owed the other way", () => {
    // Settled, and then a split was deleted or made smaller.
    expect(owed([split("2031-02-10", 50), repayment("2031-03-02", -80, "2031-02")])).toEqual([
      ["2031-02", -30],
    ]);
  });

  it("pays the oldest months off first with a repayment toward the whole balance, old ones included", () => {
    const items = [split("2031-03-08", 100), split("2031-02-10", 50), split("2031-01-10", 40)];
    for (const month of [null, undefined]) {
      const { months, whole } = balanceByMonth([...items, repayment("2031-03-02", -60, month)]);
      expect(months.map(({ amount, fromWhole }) => [amount, fromWhole])).toEqual([
        [100, 0],
        [30, -20],
        [0, -40],
      ]);
      expect(whole).toHaveLength(1);
    }
  });

  it("works from the other adult's side too", () => {
    expect(
      owed([
        split("2031-03-08", -100),
        split("2031-02-10", -50),
        repayment("2031-03-02", 60, null),
      ]),
    ).toEqual([
      ["2031-03", -90],
      ["2031-02", 0],
    ]);
  });

  it("settles every month once the whole balance is paid, months owed in opposite directions included", () => {
    const items = [split("2031-03-08", -30), split("2031-02-10", 100)];
    expect(owed([...items, repayment("2031-03-20", -70, null)])).toEqual([
      ["2031-03", 0],
      ["2031-02", 0],
    ]);
    // After a repayment for one month, and after one of too much that was paid back again.
    expect(
      owed([...items, repayment("2031-03-20", -100, "2031-02"), repayment("2031-03-21", 30, null)]),
    ).toEqual([
      ["2031-03", 0],
      ["2031-02", 0],
    ]);
    expect(
      owed([
        split("2031-03-08", -100),
        split("2031-02-10", 100),
        repayment("2031-03-20", 50, null),
        repayment("2031-03-21", -50, null),
      ]),
    ).toEqual([
      ["2031-03", 0],
      ["2031-02", 0],
    ]);
  });

  it("keeps what's paid beyond every month for the next one", () => {
    const early = [split("2031-02-10", 50), repayment("2031-02-20", -80, null)];
    expect(owed(early)).toEqual([["2031-02", 0]]);
    expect(owed([split("2031-03-08", 100), ...early])).toEqual([
      ["2031-03", 70],
      ["2031-02", 0],
    ]);
  });
});
