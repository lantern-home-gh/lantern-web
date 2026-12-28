// top-transactions.test.ts: each category's largest transactions: ranked by what each counts there, a transaction's
// shares in one category added up, netted ones and refunds left out, ties in a fixed order, and "+N more".

import { describe, expect, it } from "vitest";
import { Temporal } from "../temporal";
import { categoryTops, type CountedShare } from "./top-transactions";

/**
 * One share's count.
 *
 * @param categoryId - Its category.
 * @param entryId - Its transaction.
 * @param amount - What it counts there.
 * @param date - Its day.
 * @returns The share.
 */
const share = (
  categoryId: string,
  entryId: string,
  amount: number,
  date = "2031-11-10",
): CountedShare => ({
  categoryId,
  entryId,
  payee: entryId,
  date: Temporal.PlainDate.from(date),
  amount,
});

describe("categoryTops", () => {
  it("BUD-6: lists a category's five largest by what each counts there, then how many more", () => {
    const shares = [10, 70, 30, 50, 20, 60, 40].map((pounds, index) =>
      share("food", `t${String(index)}`, pounds * 100),
    );
    const [food] = categoryTops(shares);
    expect(food?.entries.map((entry) => entry.amount)).toEqual([7000, 6000, 5000, 4000, 3000]);
    expect(food?.more).toBe(2);
  });

  it("BUD-6: ranks a split by the share counted here, and adds up one transaction's shares in a category", () => {
    // The 300 dinner split 150 and 150 counts 150 in one budget; in the Household view both shares count, 300.
    const one = categoryTops([share("dining", "dinner", 15_000), share("dining", "lunch", 20_000)]);
    expect(one[0]?.entries.map((entry) => entry.entryId)).toEqual(["lunch", "dinner"]);
    const both = categoryTops([
      share("dining", "dinner", 15_000),
      share("dining", "dinner", 15_000),
      share("dining", "lunch", 20_000),
    ]);
    expect(both[0]?.entries.map((entry) => [entry.entryId, entry.amount])).toEqual([
      ["dinner", 30_000],
      ["lunch", 20_000],
    ]);
  });

  it("BUD-6 and BUD-10: leaves out what counts nothing once netted, and refunds, from the list and the count", () => {
    const tops = categoryTops([
      share("dining", "paid-back", 0),
      share("dining", "refund", -2000),
      share("dining", "dinner", 8300),
      share("gifts", "returned", -500),
    ]);
    expect(tops).toEqual([
      {
        categoryId: "dining",
        entries: [expect.objectContaining({ entryId: "dinner", amount: 8300 })],
        more: 0,
      },
    ]);
  });

  it("BUD-6: orders equal amounts by the later day, then by id", () => {
    const [food] = categoryTops([
      share("food", "b", 1000, "2031-11-02"),
      share("food", "a", 1000, "2031-11-02"),
      share("food", "c", 1000, "2031-11-20"),
    ]);
    expect(food?.entries.map((entry) => entry.entryId)).toEqual(["c", "a", "b"]);
  });

  it("BUD-6: lists income categories the same way", () => {
    const tops = categoryTops([share("salary", "may", 300_000), share("side", "gig", 20_000)]);
    expect(tops.map((top) => [top.categoryId, top.entries.length, top.more])).toEqual([
      ["salary", 1, 0],
      ["side", 1, 0],
    ]);
  });
});
