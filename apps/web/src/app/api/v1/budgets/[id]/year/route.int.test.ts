// route.int.test.ts: the year read's largest transactions per category: one's own share, netted for paybacks, both
// halves of a split in the Household view, and nothing from a budget the reader doesn't read.

// BUD-6 (#1909).

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { budgetYearSchema, type BudgetYear, type NewBudgetEntryBody } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST } from "../../../budget/entries/route";
import { PUT as TIE } from "../../../budget/ties/route";
import { call, seedHousehold, type Seed } from "../../../members/test-support";
import { PUT as SHARE } from "../../me/viewers/route";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../../../members/test-support"));

const db = getDb();
let seed: Seed;
let jo: string;
let sam: string;
let budgets: Record<string, string>;
let dining: string;
let side: string;
let ids = 0;

/** A category's largest transactions, as the year read gives them. */
type YearTop = NonNullable<BudgetYear["top"]>[number];

/**
 * A fresh transaction id.
 *
 * @returns It.
 */
const nextId = () => {
  ids += 1;
  return `0190f3a0-0000-7000-8000-${ids.toString(16).padStart(12, "0")}`;
};

/**
 * Adds a transaction, Jo's unless told otherwise.
 *
 * @param body - Its fields, without the id.
 * @param principal - Who pays.
 * @returns Its id.
 */
async function add(body: Omit<NewBudgetEntryBody, "id">, principal: Principal = seed.admin) {
  const id = nextId();
  const response = await call(POST, "POST", "/api/v1/budget/entries", {
    principal,
    body: { id, ...body },
  });
  expect(response.status).toBeLessThan(300);
  return id;
}

/**
 * A budget's 2031, as a reader sees it: each category's largest transactions.
 *
 * @param id - A budget's id, or `household`.
 * @param principal - Who reads.
 * @returns The response's status and the tops by category.
 */
async function topsOf(id: string, principal: Principal) {
  const response = await call(GET, "GET", `/api/v1/budgets/${id}/year?year=2031`, {
    principal,
    params: { id },
  });
  if (response.status !== 200) return { status: response.status, tops: new Map<string, YearTop>() };
  const body = budgetYearSchema.parse(await response.json());
  return {
    status: 200,
    tops: new Map<string, YearTop>((body.top ?? []).map((top) => [top.categoryId, top])),
  };
}

beforeAll(async () => {
  seed = await seedHousehold();
  jo = seed.ids.admin;
  sam = seed.ids.adult;
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  budgets = Object.fromEntries(
    await Promise.all(
      [jo, sam].map(async (memberId) => [
        memberId,
        (await db.budget.create({ data: { memberId } })).id,
      ]),
    ),
  ) as Record<string, string>;
  [dining, side] = (
    await Promise.all([
      db.budgetCategory.create({ data: { kind: "expense", name: "Dining out" } }),
      db.budgetCategory.create({ data: { kind: "income", name: "Side income" } }),
    ])
  ).map((row) => row.id) as [string, string];
  // Jo's 300 dinner, split with Sam 150 each, of which Kelly pays Jo back 100.
  const dinner = await add({
    date: "2031-11-15",
    amount: 30_000,
    payee: "Tres Amigos",
    categoryId: dining,
    split: [
      { memberId: jo, amount: 15_000 },
      { memberId: sam, amount: 15_000 },
    ],
  });
  const payback = await add({
    date: "2031-11-16",
    amount: 10_000,
    payee: "Kelly Parker",
    categoryId: side,
  });
  expect(
    (
      await call(TIE, "PUT", "/api/v1/budget/ties", {
        principal: seed.admin,
        body: { incomeId: payback, expenseId: dinner },
      })
    ).status,
  ).toBe(204);
  await add({ date: "2031-03-02", amount: 9000, payee: "Pizza Express", categoryId: dining });
  await add({ date: "2031-02-10", amount: 4000, payee: "Gig", categoryId: side });
  // Sam's own lunch, which only Sam's budget, or a budget view Sam shares, holds.
  await add(
    { date: "2031-06-01", amount: 12_000, payee: "Sam's lunch", categoryId: dining },
    seed.adult,
  );
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budgets/:id/year: the largest transactions", () => {
  it("BUD-6 and BUD-10: lists Jo's own share, netted for the payback, and the income it nets away", async () => {
    const { status, tops } = await topsOf(budgets[jo] ?? "", seed.admin);
    expect(status).toBe(200);
    // Jo's 150 share less the 100 paid back is 50, below the 90 pizza; the payback's income nets to nothing.
    expect(tops.get(dining)?.entries.map((entry) => [entry.payee, entry.amount])).toEqual([
      ["Pizza Express", 9000],
      ["Tres Amigos", 5000],
    ]);
    expect(tops.get(side)?.entries.map((entry) => entry.payee)).toEqual(["Gig"]);
    expect(tops.get(dining)?.more).toBe(0);
  });

  it("BUD-6: lists only what Sam's own budget holds, never Jo's own transactions", async () => {
    const { tops } = await topsOf(budgets[sam] ?? "", seed.adult);
    expect(tops.get(dining)?.entries.map((entry) => [entry.payee, entry.amount])).toEqual([
      ["Tres Amigos", 15_000],
      ["Sam's lunch", 12_000],
    ]);
    expect(tops.has(side)).toBe(false);
    // Sam hasn't been shared Jo's budget, so Sam's Household view is Sam's own.
    const household = await topsOf("household", seed.adult);
    expect(household.tops.get(dining)?.entries.map((entry) => entry.payee)).toEqual([
      "Tres Amigos",
      "Sam's lunch",
    ]);
    expect((await topsOf(budgets[jo] ?? "", seed.adult)).status).toBe(404);
  });

  it("BUD-6: adds both halves of a split in a Household view that holds both budgets", async () => {
    expect(
      (
        await call(SHARE, "PUT", "/api/v1/budgets/me/viewers", {
          principal: seed.adult,
          body: { memberIds: [jo] },
        })
      ).status,
    ).toBeLessThan(300);
    const { tops } = await topsOf("household", seed.admin);
    // Jo's netted 50 and Sam's 150 of the dinner make 200, above Sam's lunch and the pizza.
    expect(tops.get(dining)?.entries.map((entry) => [entry.payee, entry.amount])).toEqual([
      ["Tres Amigos", 20_000],
      ["Sam's lunch", 12_000],
      ["Pizza Express", 9000],
    ]);
  });
});
