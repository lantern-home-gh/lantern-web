// entry-parts.test.ts: a transaction's parts as a budget reads them, the whole share across them, and a merchant's
// proportions over a total.

import { describe, expect, it } from "vitest";
import type { BudgetEntry } from "../api/budget";
import { budgetShares, entryParts, proportionAmounts, wholeShare } from "./entry-parts";

const JO = "0190f3a0-0000-7000-8000-000000000001";

const share = (id: string, categoryId: string, amount: number) => ({
  id,
  memberId: JO,
  categoryId,
  amount,
  addedByMemberId: JO,
});

describe("proportionAmounts", () => {
  // #1828: Costco at 80% groceries and 20% household starts a £200 bill at £160 and £40.
  it("BUD-9: gives each category its proportion of the total", () => {
    expect(
      proportionAmounts(20_000, [
        { categoryId: "groceries", share: 8000 },
        { categoryId: "household", share: 2000 },
      ]),
    ).toEqual([
      { categoryId: "groceries", amount: 16_000 },
      { categoryId: "household", amount: 4_000 },
    ]);
  });

  it("BUD-9: puts the odd cents in the largest proportion's part, adding up to the total either way round", () => {
    const thirds = [
      { categoryId: "a", share: 3333 },
      { categoryId: "b", share: 3334 },
      { categoryId: "c", share: 3333 },
    ];
    expect(proportionAmounts(100, thirds)).toEqual([
      { categoryId: "a", amount: 33 },
      { categoryId: "b", amount: 34 },
      { categoryId: "c", amount: 33 },
    ]);
    // A refund divides the same way.
    const refund = proportionAmounts(-1001, thirds);
    expect(refund.reduce((sum, part) => sum + part.amount, 0)).toBe(-1001);
    expect(refund.map((part) => part.amount)).toEqual([-333, -335, -333]);
    // Equals: the first takes the odd cent.
    expect(
      proportionAmounts(3, [
        { categoryId: "a", share: 5000 },
        { categoryId: "b", share: 5000 },
      ]),
    ).toEqual([
      { categoryId: "a", amount: 2 },
      { categoryId: "b", amount: 1 },
    ]);
    expect(proportionAmounts(500, [])).toEqual([]);
  });
});

describe("entryParts and the whole share", () => {
  const old: Pick<BudgetEntry, "parts" | "share" | "split" | "amount"> = {
    amount: 4250,
    share: share("s1", "groceries", 4250),
    split: [{ memberId: JO, amount: 4250 }],
  };

  it("BUD-9: reads a transaction from before parts as its one part", () => {
    expect(entryParts(old)).toEqual([
      { id: "s1", categoryId: "groceries", amount: 4250, share: old.share, split: old.split },
    ]);
    expect(budgetShares(old)).toEqual([old.share]);
  });

  it("BUD-9: gives a budget's shares of a bill's parts, and their whole under the largest one's category", () => {
    const bill = {
      ...old,
      amount: 15_000,
      parts: [
        {
          id: "p1",
          categoryId: "groceries",
          amount: 10_000,
          share: share("s1", "groceries", 5_000),
          split: null,
        },
        {
          id: "p2",
          categoryId: "dining",
          amount: 5_000,
          share: share("s2", "dining", 7_000),
          split: null,
        },
        { id: "p3", categoryId: "home", amount: 1_000, share: null, split: null },
      ],
    };
    expect(budgetShares(bill).map((each) => each.id)).toEqual(["s1", "s2"]);
    expect(wholeShare(budgetShares(bill))).toMatchObject({
      id: "s2",
      categoryId: "dining",
      amount: 12_000,
    });
    expect(wholeShare([])).toBeNull();
  });
});
