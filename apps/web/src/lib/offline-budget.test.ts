// offline-budget.test.ts: the budget's overlay: waiting adds, changes, refiles, deletes, and sends back folded into a
// month's transactions, and the month's figures worked out again from them.

import { Temporal, monthFigures, type BudgetEntry, type BudgetMonth } from "@app/shared";
import { describe, expect, it } from "vitest";
import { applyPendingEntryWrites, applyPendingMonthWrites } from "./offline-budget";
import { BUDGET_WRITES } from "./offline-writes-budget";

const JO = "0190f3a0-0000-7000-8000-000000000001";
const SAM = "0190f3a0-0000-7000-8000-000000000002";
const GROCERIES = "0190f3a0-0000-7000-8000-0000000000c1";
const DINING = "0190f3a0-0000-7000-8000-0000000000c2";
const MARCH = Temporal.PlainYearMonth.from("2031-03");

/**
 * A transaction Jo paid, whole in Jo's budget.
 *
 * @param id - Its id.
 * @param amount - Its total.
 * @param date - Its day.
 * @returns The transaction.
 */
function entry(id: string, amount: number, date = "2031-03-04"): BudgetEntry {
  return {
    id,
    date: Temporal.PlainDate.from(date),
    amount,
    payee: "Tesco",
    note: null,
    paidByMemberId: JO,
    source: "typed",
    repeatId: null,
    share: { id: `s-${id}`, memberId: JO, categoryId: GROCERIES, amount, addedByMemberId: JO },
    split: [{ memberId: JO, amount }],
  };
}

/**
 * A waiting write.
 *
 * @param key - Which write.
 * @param variables - Its variables.
 * @returns It, as the queue lists it.
 */
function waiting(key: readonly string[], variables: object) {
  return { key, variables };
}

/**
 * A waiting add.
 *
 * @param id - Its id.
 * @param amount - Its total.
 * @param extra - Other fields: the day, the category, the split, who paid.
 * @returns The write.
 */
function add(id: string, amount: number, extra: Record<string, unknown> = {}) {
  const { payerId = JO, ...body } = extra;
  return waiting(BUDGET_WRITES.create, {
    payerId,
    body: { id, date: "2031-03-06", amount, payee: "Pizza", categoryId: DINING, ...body },
  });
}

describe("BUD-3: applyPendingEntryWrites", () => {
  const base = [entry("e1", 4250)];

  it("adds a waiting transaction in the month, marked, newest day first, and leaves out another month's", () => {
    const shown = applyPendingEntryWrites(
      base,
      [add("e2", 1200), add("e3", 900, { date: "2031-04-01" })],
      JO,
      MARCH,
    );
    expect(shown.map((row) => [row.id, row.share.amount, row.pending])).toEqual([
      ["e2", 1200, true],
      ["e1", 4250, undefined],
    ]);
  });

  it("counts a split add's own share, and someone else's payment only where it has a share", () => {
    const split = add("e4", 20_001, {
      payerId: SAM,
      split: [
        { memberId: SAM, amount: 10_001 },
        { memberId: JO, amount: 10_000 },
      ],
    });
    expect(applyPendingEntryWrites([], [split], JO, MARCH)[0]).toMatchObject({
      share: { memberId: JO, amount: 10_000, addedByMemberId: SAM },
      split: null,
    });
    expect(applyPendingEntryWrites([], [add("e5", 500, { payerId: SAM })], JO, MARCH)).toEqual([]);
  });

  it("applies a change, a refile, a delete, and a send back", () => {
    const changed = applyPendingEntryWrites(
      base,
      [waiting(BUDGET_WRITES.update, { id: "e1", body: { amount: 5000, categoryId: DINING } })],
      JO,
      MARCH,
    );
    expect(changed[0]).toMatchObject({
      amount: 5000,
      share: { amount: 5000, categoryId: DINING },
      pending: true,
    });
    const refiled = applyPendingEntryWrites(
      base,
      [waiting(BUDGET_WRITES.refile, { shareId: "s-e1", categoryId: DINING })],
      JO,
      MARCH,
    );
    expect(refiled[0]?.share.categoryId).toBe(DINING);
    for (const gone of [
      waiting(BUDGET_WRITES.remove, { id: "e1" }),
      waiting(BUDGET_WRITES.sendBack, { shareId: "s-e1" }),
    ]) {
      expect(applyPendingEntryWrites(base, [gone], JO, MARCH)).toEqual([]);
    }
    // Moved to another month, it leaves this one.
    const moved = applyPendingEntryWrites(
      base,
      [waiting(BUDGET_WRITES.update, { id: "e1", body: { date: "2031-04-02" } })],
      JO,
      MARCH,
    );
    expect(moved).toEqual([]);
  });

  it("doesn't add twice a transaction the server already has", () => {
    expect(applyPendingEntryWrites([entry("e2", 1200)], [add("e2", 1200)], JO, MARCH)).toHaveLength(
      1,
    );
  });
});

describe("BUD-6: applyPendingMonthWrites", () => {
  const figures: BudgetMonth = {
    month: MARCH,
    ...monthFigures([
      { categoryId: GROCERIES, kind: "expense", planned: 6000, actual: 4250 },
      { categoryId: DINING, kind: "expense", planned: 2000, actual: 0 },
    ]),
  };

  it("moves each category's actual by what the waiting writes change, and works the month out again", () => {
    const before = [entry("e1", 4250)];
    const after = applyPendingEntryWrites(
      before,
      [add("e2", 1200), waiting(BUDGET_WRITES.update, { id: "e1", body: { amount: 5000 } })],
      JO,
      MARCH,
    );
    const shown = applyPendingMonthWrites(figures, before, after);
    expect(shown.categories.map((line) => [line.categoryId, line.actual])).toEqual([
      [GROCERIES, 5000],
      [DINING, 1200],
    ]);
    expect(shown.expenses).toEqual({ planned: 8000, actual: 6200, difference: -1800 });
    expect(shown.month.toString()).toBe("2031-03");
  });

  it("gives the figures back as they are when nothing waiting changes them", () => {
    const before = [entry("e1", 4250)];
    expect(applyPendingMonthWrites(figures, before, before)).toBe(figures);
  });
});

describe("BUD-9: a bill across categories, waiting", () => {
  // Jo's Costco bill: groceries split with Sam, and dining Jo keeps.
  const bill = add("e9", 15_000, {
    categoryId: undefined,
    parts: [
      {
        categoryId: GROCERIES,
        amount: 10_000,
        split: [
          { memberId: JO, amount: 5_000 },
          { memberId: SAM, amount: 5_000 },
        ],
      },
      { categoryId: DINING, amount: 5_000 },
    ],
  });

  it("shows each part with this budget's share of it, and the whole share across them", () => {
    const [jo] = applyPendingEntryWrites([], [bill], JO, MARCH);
    expect(jo?.parts?.map((part) => [part.categoryId, part.amount, part.share?.amount])).toEqual([
      [GROCERIES, 10_000, 5_000],
      [DINING, 5_000, 5_000],
    ]);
    expect(jo?.share).toMatchObject({ amount: 10_000, categoryId: GROCERIES });
    // Sam has a share of the groceries alone, and sees no split.
    const [sam] = applyPendingEntryWrites([], [bill], SAM, MARCH);
    expect(sam?.parts?.map((part) => part.share?.amount ?? null)).toEqual([5_000, null]);
    expect(sam?.split).toBeNull();
  });

  it("refiles and sends back one part's share, and keeps the parts through a memo or a total alone", () => {
    const [shown] = applyPendingEntryWrites([], [bill], SAM, MARCH);
    if (shown === undefined) throw new Error("The bill shows.");
    const shareId = shown.parts?.[0]?.share?.id ?? "";
    const refiled = applyPendingEntryWrites(
      [shown],
      [waiting(BUDGET_WRITES.refile, { shareId, categoryId: DINING })],
      SAM,
      MARCH,
    );
    expect(refiled[0]?.parts?.[0]?.share?.categoryId).toBe(DINING);
    // Sam's one share sent back, the bill leaves Sam's budget.
    expect(
      applyPendingEntryWrites([shown], [waiting(BUDGET_WRITES.sendBack, { shareId })], SAM, MARCH),
    ).toEqual([]);
    const [jo] = applyPendingEntryWrites([], [bill], JO, MARCH);
    if (jo === undefined) throw new Error("The bill shows.");
    for (const body of [{ note: "Party" }, { amount: 20_000 }]) {
      const [kept] = applyPendingEntryWrites(
        [jo],
        [waiting(BUDGET_WRITES.update, { id: "e9", body })],
        JO,
        MARCH,
      );
      expect(kept?.parts?.map((part) => part.amount)).toEqual([10_000, 5_000]);
    }
  });

  it("moves each category's actual by its part, not the whole bill", () => {
    const figures: BudgetMonth = {
      month: MARCH,
      ...monthFigures([
        { categoryId: GROCERIES, kind: "expense", planned: 6000, actual: 0 },
        { categoryId: DINING, kind: "expense", planned: 2000, actual: 0 },
      ]),
    };
    const after = applyPendingEntryWrites([], [bill], JO, MARCH);
    expect(
      applyPendingMonthWrites(figures, [], after).categories.map((line) => line.actual),
    ).toEqual([5_000, 5_000]);
  });
});

// #1892: a tied pair nets in the cached figures, as the server's do; deleting one side while offline moves the figures
// as the server would once it lands: the deleted side's netted amount leaves, and the other counts in full again.
describe("BUD-10: a tie, waiting", () => {
  const SIDE = "0190f3a0-0000-7000-8000-0000000000c3";
  const dinner: BudgetEntry = {
    ...entry("dinner", 30_000),
    share: {
      id: "s-dinner",
      memberId: JO,
      categoryId: DINING,
      amount: 30_000,
      addedByMemberId: JO,
    },
    paidBackBy: {
      entryId: "payback",
      payee: "Kelly Parker",
      date: Temporal.PlainDate.from("2031-03-05"),
      amount: 21_700,
    },
  };
  const payback: BudgetEntry = {
    ...entry("payback", 21_700, "2031-03-05"),
    share: { id: "s-payback", memberId: JO, categoryId: SIDE, amount: 21_700, addedByMemberId: JO },
    paysBack: {
      entryId: "dinner",
      payee: "Tres Amigos",
      date: Temporal.PlainDate.from("2031-03-04"),
      amount: 21_700,
    },
  };
  // As the server read them: 300 less 217 under Dining, nothing under Side income.
  const figures: BudgetMonth = {
    month: MARCH,
    ...monthFigures([
      { categoryId: SIDE, kind: "income", planned: 0, actual: 0 },
      { categoryId: DINING, kind: "expense", planned: 0, actual: 8300 },
    ]),
  };

  it("leaves the netted figures as they are, then moves them as the server will when one side is deleted", () => {
    const before = [dinner, payback];
    expect(applyPendingMonthWrites(figures, before, before)).toBe(figures);
    const after = applyPendingEntryWrites(
      before,
      [waiting(BUDGET_WRITES.remove, { id: "dinner" })],
      JO,
      MARCH,
    );
    expect(after.map((shown) => [shown.id, shown.paysBack ?? null])).toEqual([["payback", null]]);
    const shown = applyPendingMonthWrites(figures, before, after);
    expect(shown.categories.map((line) => [line.categoryId, line.actual])).toEqual([
      [SIDE, 21_700],
      [DINING, 0],
    ]);
  });
});

// #1893: tying and untying are queued writes; the overlay shows the tie on both rows and nets the figures at once.
describe("BUD-10: tying and untying, waiting", () => {
  const SIDE = "0190f3a0-0000-7000-8000-0000000000c3";
  const dinner: BudgetEntry = {
    ...entry("dinner", 30_000),
    share: {
      id: "s-dinner",
      memberId: JO,
      categoryId: DINING,
      amount: 30_000,
      addedByMemberId: JO,
    },
  };
  const payback: BudgetEntry = {
    ...entry("payback", 21_700, "2031-03-05"),
    share: { id: "s-payback", memberId: JO, categoryId: SIDE, amount: 21_700, addedByMemberId: JO },
  };
  const figures: BudgetMonth = {
    month: MARCH,
    ...monthFigures([
      { categoryId: SIDE, kind: "income", planned: 0, actual: 21_700 },
      { categoryId: DINING, kind: "expense", planned: 0, actual: 30_000 },
    ]),
  };
  const tie = waiting(BUDGET_WRITES.tie, {
    income: { id: "payback", payee: "Kelly Parker", date: "2031-03-05", amount: 21_700 },
    expense: { id: "dinner", payee: "Tres Amigos", date: "2031-03-04", amount: 30_000 },
  });

  it("shows a waiting tie on both rows and nets the month at once", () => {
    const before = [dinner, payback];
    const after = applyPendingEntryWrites(before, [tie], JO, MARCH);
    const byId = new Map(after.map((shown) => [shown.id, shown]));
    expect(byId.get("dinner")?.paidBackBy).toMatchObject({
      entryId: "payback",
      payee: "Kelly Parker",
      amount: 21_700,
    });
    expect(byId.get("payback")?.paysBack).toMatchObject({
      entryId: "dinner",
      payee: "Tres Amigos",
      amount: 21_700,
    });
    expect(byId.get("dinner")?.pending).toBe(true);
    const shown = applyPendingMonthWrites(figures, before, after);
    expect(shown.categories.map((line) => [line.categoryId, line.actual])).toEqual([
      [SIDE, 0],
      [DINING, 8300],
    ]);
  });

  it("shows a second waiting tie with what was left, counts the side's ties, and unties one pair alone (#1992)", () => {
    const cinema: BudgetEntry = {
      ...entry("cinema", 10_000),
      share: {
        id: "s-cinema",
        memberId: JO,
        categoryId: DINING,
        amount: 10_000,
        addedByMemberId: JO,
      },
    };
    const transfer: BudgetEntry = {
      ...entry("transfer", 25_000, "2031-03-05"),
      share: {
        id: "s-transfer",
        memberId: JO,
        categoryId: SIDE,
        amount: 25_000,
        addedByMemberId: JO,
      },
    };
    const first = waiting(BUDGET_WRITES.tie, {
      income: { id: "transfer", payee: "Kelly", date: "2031-03-05", amount: 25_000, ties: 0 },
      expense: { id: "dinner", payee: "Tres Amigos", date: "2031-03-04", amount: 30_000, ties: 0 },
    });
    // What the transfer had left once the dinner took all 250 of it: nothing, so the cinema's tie takes nothing.
    const second = waiting(BUDGET_WRITES.tie, {
      income: { id: "transfer", payee: "Kelly", date: "2031-03-05", amount: 0, ties: 1 },
      expense: { id: "cinema", payee: "Cinema", date: "2031-03-04", amount: 10_000, ties: 0 },
    });
    const tied = new Map(
      applyPendingEntryWrites([dinner, cinema, transfer], [first, second], JO, MARCH).map(
        (shown) => [shown.id, shown],
      ),
    );
    expect(tied.get("transfer")?.paysBackTies?.map((each) => [each.entryId, each.amount])).toEqual([
      ["dinner", 25_000],
      ["cinema", 0],
    ]);
    // The dinner's tie learns the transfer now has another.
    expect(tied.get("dinner")?.paidBackByTies).toEqual([
      expect.objectContaining({ entryId: "transfer", otherTies: 1 }),
    ]);
    const untied = new Map(
      applyPendingEntryWrites(
        [dinner, cinema, transfer],
        [first, second, waiting(BUDGET_WRITES.untie, { id: "cinema", with: "transfer" })],
        JO,
        MARCH,
      ).map((shown) => [shown.id, shown]),
    );
    expect(untied.get("transfer")?.paysBackTies?.map((each) => each.entryId)).toEqual(["dinner"]);
    expect(untied.get("cinema")?.paidBackByTies).toEqual([]);
    expect(untied.get("dinner")?.paidBackByTies).toEqual([
      expect.objectContaining({ entryId: "transfer", otherTies: 0 }),
    ]);
  });

  it("takes a waiting untie off both rows, from either side", () => {
    const after = applyPendingEntryWrites(
      [dinner, payback],
      [tie, waiting(BUDGET_WRITES.untie, { id: "dinner" })],
      JO,
      MARCH,
    );
    expect(after.every((shown) => shown.paysBack == null && shown.paidBackBy == null)).toBe(true);
  });
});
