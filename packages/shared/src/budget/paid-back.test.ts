// paid-back.test.ts: how much each tie pays back, which ties keep the shape, how a transaction reads its ties, and in
// whose budget they show.

import { describe, expect, it } from "vitest";
import type { BudgetEntry } from "../api/budget";
import {
  allocateTied,
  allocateTies,
  entryTies,
  nettedShares,
  paidBackByTies,
  tieAllowed,
  tiedAmount,
  tieShows,
} from "./paid-back";

describe("paid back", () => {
  it("BUD-10: takes the smaller of the income and the adult's own share, the excess staying income", () => {
    // The SPEC's dinner: 300 paid, 217 back.
    expect(tiedAmount(21_700n, 30_000n)).toBe(21_700n);
    // Paid back in full, or more.
    expect(tiedAmount(30_000n, 30_000n)).toBe(30_000n);
    expect(tiedAmount(40_000n, 30_000n)).toBe(30_000n);
    // A split dinner: only the payer's own 150 nets.
    expect(tiedAmount(21_700n, 15_000n)).toBe(15_000n);
  });

  it("BUD-10: takes nothing for a total that isn't above zero", () => {
    expect(tiedAmount(-500n, 30_000n)).toBe(0n);
    expect(tiedAmount(21_700n, 0n)).toBe(0n);
    expect(tiedAmount(21_700n, -1000n)).toBe(0n);
  });

  it("BUD-10: shows the tie only in the payer's own budget", () => {
    expect(tieShows("jo", "jo")).toBe(true);
    expect(tieShows("sam", "jo")).toBe(false);
  });
});

describe("several ties", () => {
  const link = (id: string, incomeId: string, expenseId: string) => ({ id, incomeId, expenseId });

  it("BUD-10: takes from one income in the order tied: 100 over a 60 and a 70 pays 60 and 40", () => {
    const brings = new Map([
      ["transfer", 10_000n],
      ["dinner", 6000n],
      ["cinema", 7000n],
    ]);
    const amounts = allocateTies(
      [link("a", "transfer", "dinner"), link("b", "transfer", "cinema")],
      brings,
    );
    expect([...amounts]).toEqual([
      ["a", 6000n],
      ["b", 4000n],
    ]);
    // Tied the other way round, the cinema takes its 70 first and the dinner the 30 left.
    expect([
      ...allocateTies([link("b", "transfer", "cinema"), link("a", "transfer", "dinner")], brings),
    ]).toEqual([
      ["b", 7000n],
      ["a", 3000n],
    ]);
  });

  it("BUD-10: takes from one expense for several incomes, one with nothing left taking nothing", () => {
    const amounts = allocateTies(
      [link("a", "kelly", "dinner"), link("b", "pat", "dinner"), link("c", "sky", "dinner")],
      new Map([
        ["dinner", 9000n],
        ["kelly", 5000n],
        ["pat", 5000n],
        ["sky", 1000n],
      ]),
    );
    expect([...amounts.values()]).toEqual([5000n, 4000n, 0n]);
  });

  it("BUD-10: allows either side to have ties, but never both, nor one of several another has", () => {
    // Nothing tied yet, or one side with ties of its own.
    expect(tieAllowed([], "transfer", "dinner")).toBe(true);
    expect(tieAllowed([link("a", "transfer", "dinner")], "transfer", "cinema")).toBe(true);
    expect(tieAllowed([link("a", "kelly", "dinner")], "pat", "dinner")).toBe(true);
    // A one-to-one tie can grow from either end.
    expect(tieAllowed([link("a", "transfer", "dinner")], "pat", "dinner")).toBe(true);
    // Both already tied.
    expect(
      tieAllowed([link("a", "transfer", "dinner"), link("b", "sky", "lunch")], "transfer", "lunch"),
    ).toBe(false);
    // The cinema is one of several the transfer pays back.
    expect(
      tieAllowed(
        [link("a", "transfer", "dinner"), link("b", "transfer", "cinema")],
        "pat",
        "cinema",
      ),
    ).toBe(false);
  });

  it("BUD-10: reads a transaction's ties, and one read before many-to-many as its one tie", () => {
    const tie = { entryId: "kelly", payee: "Kelly", date: "2031-11-16", amount: 5000 };
    const before = { paidBackBy: tie } as unknown as BudgetEntry;
    expect(paidBackByTies(before)).toEqual([tie]);
    const now = {
      paidBackByTies: [tie, { ...tie, entryId: "pat" }],
      paidBackBy: tie,
    } as unknown as BudgetEntry;
    expect(entryTies(now).map((each) => each.entryId)).toEqual(["kelly", "pat"]);
  });
});

/**
 * A transaction read in its payer's budget: a part per category, each with the payer's own share.
 *
 * @param parts - Each part's category and the payer's share of it, in minor units.
 * @param tie - Its tie, or none.
 * @param tie.side - Which side it is: `paysBack` on an income, `paidBackBy` on an expense.
 * @param tie.amount - The tied amount, as the read gives it.
 * @returns The transaction.
 */
function entry(
  parts: readonly [string, number][],
  tie?: { readonly side: "paysBack" | "paidBackBy"; readonly amount: number },
): BudgetEntry {
  const total = parts.reduce((sum, [, amount]) => sum + amount, 0);
  const share = (categoryId: string, amount: number, index: number) => ({
    id: `share-${String(index)}`,
    memberId: "jo",
    categoryId,
    amount,
    addedByMemberId: null,
  });
  return {
    id: "entry",
    date: "2031-11-15",
    amount: total,
    payee: "Tres Amigos",
    note: null,
    paidByMemberId: "jo",
    source: "typed",
    repeatId: null,
    parts: parts.map(([categoryId, amount], index) => ({
      id: `part-${String(index)}`,
      categoryId,
      amount,
      share: share(categoryId, amount, index),
      split: null,
    })),
    share: share(parts[0]?.[0] ?? "", total, 0),
    split: null,
    ...(tie === undefined
      ? {}
      : {
          [tie.side]: {
            entryId: "other",
            payee: "Kelly Parker",
            date: "2031-11-16",
            amount: tie.amount,
          },
        }),
  } as unknown as BudgetEntry;
}

const amounts = (shown: BudgetEntry) => nettedShares(shown).map((share) => share.amount);

describe("netting a tie", () => {
  it("BUD-10: nets a transaction by all its ties", () => {
    const shown = {
      ...entry([["dining", 13_000]]),
      paidBackByTies: [
        { entryId: "kelly", payee: "Kelly", date: "2031-11-16", amount: 6000 },
        { entryId: "pat", payee: "Pat", date: "2031-11-16", amount: 4000 },
      ],
    } as unknown as BudgetEntry;
    expect(amounts(shown)).toEqual([3000]);
  });

  it("BUD-10: spreads the tied amount over the shares in proportion, the odd units on the largest", () => {
    expect(allocateTied([16_000n, 4000n], 10_000n)).toEqual([8000n, 2000n]);
    expect(allocateTied([100n, 100n, 101n], 100n)).toEqual([33n, 33n, 34n]);
    // Never more than the shares hold, and nothing for no tie.
    expect(allocateTied([5000n], 9000n)).toEqual([5000n]);
    expect(allocateTied([5000n, 1000n], 0n)).toEqual([0n, 0n]);
  });

  it("BUD-10: counts the SPEC's 300 dinner with 217 back as 83, and one paid back in full as 0", () => {
    expect(amounts(entry([["dining", 30_000]], { side: "paidBackBy", amount: 21_700 }))).toEqual([
      8300,
    ]);
    expect(amounts(entry([["dining", 30_000]], { side: "paidBackBy", amount: 30_000 }))).toEqual([
      0,
    ]);
    // Untied, it counts in full.
    expect(amounts(entry([["dining", 30_000]]))).toEqual([30_000]);
  });

  it("BUD-10: leaves an income's excess as income, and its tied part out", () => {
    // 400 back on a 300 dinner: the tie takes 300 (the read's tied amount), 100 stays income.
    expect(amounts(entry([["side", 40_000]], { side: "paysBack", amount: 30_000 }))).toEqual([
      10_000,
    ]);
    expect(amounts(entry([["side", 21_700]], { side: "paysBack", amount: 21_700 }))).toEqual([0]);
  });

  it("BUD-10: nets a bill's parts in proportion to the payer's share of each", () => {
    expect(
      amounts(
        entry(
          [
            ["groceries", 16_000],
            ["household", 4000],
          ],
          { side: "paidBackBy", amount: 10_000 },
        ),
      ),
    ).toEqual([8000, 2000]);
  });

  it("BUD-10: nets a split's payer share alone, capped at it", () => {
    // Jo's own 150 of a 300 dinner split with Sam; the read's tied amount is already capped at 150.
    expect(amounts(entry([["dining", 15_000]], { side: "paidBackBy", amount: 15_000 }))).toEqual([
      0,
    ]);
  });
});
