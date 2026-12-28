// paid-back.test.ts: which transactions another tie can be chosen from, in what order, what's left to tie, and what a
// tied row says, a line per tie.

import { Temporal, type BudgetEntry } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  kindOfEntry,
  oneOfSeveral,
  tieAmountOf,
  tieCandidates,
  tieLeftOf,
  tieWords,
} from "./paid-back";

const JO = "0190f3a0-0000-7000-8000-000000000001";
const SAM = "0190f3a0-0000-7000-8000-000000000002";
const DINING = "dining";
const SIDE = "side";
const KINDS: Record<string, "income" | "expense"> = { [DINING]: "expense", [SIDE]: "income" };
const kindOf = (id: string) => KINDS[id];

/**
 * A transaction in its payer's budget.
 *
 * @param id - Its id.
 * @param categoryId - Its one category.
 * @param amount - Its total.
 * @param date - Its day.
 * @param extra - Other fields: the payee, who paid, a tie.
 * @returns The transaction.
 */
function entry(
  id: string,
  categoryId: string,
  amount: number,
  date: string,
  extra: Partial<BudgetEntry> = {},
): BudgetEntry {
  const share = { id: `s-${id}`, memberId: JO, categoryId, amount, addedByMemberId: JO };
  return {
    id,
    date: Temporal.PlainDate.from(date),
    amount,
    payee: id,
    note: null,
    paidByMemberId: JO,
    source: "typed",
    repeatId: null,
    parts: [{ id: `p-${id}`, categoryId, amount, share, split: null }],
    share,
    split: null,
    ...extra,
  };
}

describe("a tie's candidates", () => {
  const payback = entry("Kelly", SIDE, 21_700, "2031-11-16");
  const around = [
    entry("Tres Amigos", DINING, 30_000, "2031-11-15"),
    entry("Cinema", DINING, 2400, "2031-11-12"),
    entry("Taxi", DINING, 1850, "2031-11-17"),
    // Left out: another income, Sam's, a refund, and one paid back in full.
    entry("Bonus", SIDE, 5000, "2031-11-16"),
    entry("Sam's dinner", DINING, 4000, "2031-11-16", { paidByMemberId: SAM }),
    entry("Refund", DINING, -1000, "2031-11-16"),
    entry("Tied", DINING, 3000, "2031-11-16", {
      paidBackBy: {
        entryId: "x",
        payee: "Pat",
        date: Temporal.PlainDate.from("2031-11-16"),
        amount: 3000,
      },
    }),
  ];

  it("BUD-10: lists the adult's own transactions of the other kind with something left, nearest day first", () => {
    expect(
      tieCandidates(payback, around, JO, kindOf, "").map((candidate) => candidate.payee),
    ).toEqual(["Taxi", "Tres Amigos", "Cinema"]);
  });

  it("BUD-10: orders them by distance across months and years, the later first on a tie", () => {
    const years = [
      entry("Last spring", DINING, 1000, "2031-03-02"),
      entry("Next summer", DINING, 1000, "2032-06-30"),
      entry("Christmas 2029", DINING, 1000, "2029-12-24"),
      entry("A day before", DINING, 1000, "2031-11-15"),
      entry("A day after", DINING, 1000, "2031-11-17"),
    ];
    expect(
      tieCandidates(payback, years, JO, kindOf, "").map((candidate) => candidate.payee),
    ).toEqual(["A day after", "A day before", "Next summer", "Last spring", "Christmas 2029"]);
    expect(tieCandidates(payback, years, JO, kindOf, "christmas")).toHaveLength(1);
  });

  it("BUD-10: narrows them by payee, ignoring accents and case", () => {
    const menu = [...around, entry("Café Olé", DINING, 900, "2031-11-20")];
    expect(
      tieCandidates(payback, menu, JO, kindOf, "cafe ole").map((candidate) => candidate.payee),
    ).toEqual(["Café Olé"]);
    expect(tieCandidates(payback, around, JO, kindOf, "amigos")).toHaveLength(1);
  });

  it("BUD-10: lists incomes for an expense, and what each brings to the tie", () => {
    const dinner = entry("Tres Amigos", DINING, 30_000, "2031-11-15");
    expect(
      tieCandidates(dinner, [payback, ...around], JO, kindOf, "").map(
        (candidate) => candidate.payee,
      ),
    ).toEqual(["Kelly", "Bonus"]);
    expect(kindOfEntry(dinner, kindOf)).toBe("expense");
    expect(tieAmountOf(dinner, "expense")).toBe(30_000);
    expect(tieAmountOf(payback, "income")).toBe(21_700);
  });
});

describe("several ties' candidates", () => {
  const day = Temporal.PlainDate.from("2031-11-16");
  const tie = (entryId: string, amount: number, otherTies = 0) => ({
    entryId,
    payee: entryId,
    date: day,
    amount,
    otherTies,
  });
  // A 50 dinner Pat paid 20 of back, so 30 is left.
  const partly = entry("Partly", DINING, 5000, "2031-11-15", {
    paidBackByTies: [tie("Pat", 2000)],
  });
  // A 40 lunch that's one of several Sky's transfer pays back.
  const shared = entry("Shared", DINING, 4000, "2031-11-15", {
    paidBackByTies: [tie("Sky", 1000, 1)],
  });
  const fresh = entry("Fresh", DINING, 1000, "2031-11-15");

  it("BUD-10: offers an untied transaction one with ties and something left, but not one of several", () => {
    const untied = entry("Kelly", SIDE, 21_700, "2031-11-16");
    expect(
      tieCandidates(untied, [partly, shared, fresh], JO, kindOf, "").map((one) => one.payee),
    ).toEqual(["Partly", "Fresh"]);
    expect(tieLeftOf(partly, "expense")).toBe(3000);
    expect(oneOfSeveral(shared)).toBe(true);
    expect(oneOfSeveral(partly)).toBe(false);
  });

  it("BUD-10: offers a tied transaction only untied ones", () => {
    const tied = entry("Kelly", SIDE, 21_700, "2031-11-16", {
      paysBackTies: [tie("Taxi", 1850)],
    });
    expect(
      tieCandidates(tied, [partly, shared, fresh], JO, kindOf, "").map((one) => one.payee),
    ).toEqual(["Fresh"]);
    expect(tieLeftOf(tied, "income")).toBe(21_700 - 1850);
  });
});

describe("a tied row's words", () => {
  const day = Temporal.PlainDate.from("2031-11-16");

  it("BUD-10: says what pays an expense back and how much, and what an income pays back", () => {
    expect(
      tieWords(
        entry("Tres Amigos", DINING, 30_000, "2031-11-15", {
          paidBackBy: { entryId: "k", payee: "Kelly Parker", date: day, amount: 21_700 },
        }),
      ),
    ).toEqual([
      expect.objectContaining({ key: "paidBackBy", payee: "Kelly Parker", amount: 21_700 }),
    ]);
    expect(
      tieWords(
        entry("Kelly", SIDE, 21_700, "2031-11-16", {
          paysBack: { entryId: "t", payee: "Tres Amigos", date: day, amount: 21_700 },
        }),
      ),
    ).toEqual([expect.objectContaining({ key: "paysBack", payee: "Tres Amigos" })]);
    expect(tieWords(entry("Taxi", DINING, 1850, "2031-11-17"))).toEqual([]);
  });

  it("BUD-10: gives a line per tie in the order tied, an income's with its amount once it pays back several", () => {
    const transfer = entry("Kelly", SIDE, 10_000, "2031-11-16", {
      paysBackTies: [
        { entryId: "d", payee: "Dinner", date: day, amount: 6000 },
        { entryId: "c", payee: "Cinema", date: day, amount: 4000 },
      ],
    });
    expect(tieWords(transfer).map((words) => [words.key, words.payee, words.amount])).toEqual([
      ["paysBackAmount", "Dinner", 6000],
      ["paysBackAmount", "Cinema", 4000],
    ]);
  });
});
