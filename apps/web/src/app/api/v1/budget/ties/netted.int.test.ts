// netted.int.test.ts: the month and year reads count a tie's netted amounts: the SPEC's dinner, paid back in full, an
// excess, a bill's parts, a split's payer share, each side in its own month, and untying restoring both.

// BUD-10 (#1892; docs/decisions/1890-paid-back.md).

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { budgetMonthSchema, budgetYearSchema, type NewBudgetEntryBody } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as MONTH } from "../../budgets/[id]/month/route";
import { GET as YEAR } from "../../budgets/[id]/year/route";
import { call, seedHousehold, type Seed } from "../../members/test-support";
import { POST } from "../entries/route";
import { DELETE as UNTIE } from "./[id]/route";
import { PUT } from "./route";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const db = getDb();
let seed: Seed;
let jo: string;
let sam: string;
let budgets: Record<string, string>;
let dining: string;
let groceries: string;
let side: string;
let ids = 0;

/**
 * Adds a transaction, Jo's unless told otherwise.
 *
 * @param body - Its fields, without the id.
 * @param principal - Who pays.
 * @returns Its id.
 */
async function add(body: Omit<NewBudgetEntryBody, "id">, principal: Principal = seed.admin) {
  ids += 1;
  const id = `0190f3a0-0000-7000-8000-${ids.toString(16).padStart(12, "0")}`;
  const response = await call(POST, "POST", "/api/v1/budget/entries", {
    principal,
    body: { id, ...body },
  });
  expect(response.status).toBeLessThan(300);
  return id;
}

/**
 * Ties an income to an expense, as Jo.
 *
 * @param incomeId - The income.
 * @param expenseId - The expense.
 */
async function tie(incomeId: string, expenseId: string) {
  const response = await call(PUT, "PUT", "/api/v1/budget/ties", {
    principal: seed.admin,
    body: { incomeId, expenseId },
  });
  expect(response.status).toBe(204);
}

/**
 * Each category's actual in a member's month.
 *
 * @param month - The month, `YYYY-MM`.
 * @param principal - Whose budget, read by them; Jo unless given.
 * @returns The actuals by category.
 */
async function actuals(month: string, principal: Principal = seed.admin) {
  const memberId = principal.kind === "user" ? (principal.memberId ?? "") : "";
  const id = budgets[memberId] ?? "";
  const response = await call(MONTH, "GET", `/api/v1/budgets/${id}/month?month=${month}`, {
    principal,
    params: { id },
  });
  const figures = budgetMonthSchema.parse(await response.json());
  return Object.fromEntries(figures.categories.map((line) => [line.categoryId, line.actual]));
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
  [dining, groceries, side] = (
    await Promise.all([
      db.budgetCategory.create({ data: { kind: "expense", name: "Dining out" } }),
      db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } }),
      db.budgetCategory.create({ data: { kind: "income", name: "Side income" } }),
    ])
  ).map((row) => row.id) as [string, string, string];
});

beforeEach(async () => {
  // Each case its own: soft-deleting every transaction leaves the months empty.
  await db.budgetTie.deleteMany();
  await db.budgetEntry.updateMany({ data: { deletedAt: new Date() } });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("netted totals", () => {
  it("BUD-10: counts the SPEC's 300 dinner with 217 back as 83, the income as nothing, and both in full once untied", async () => {
    const dinner = await add({
      date: "2031-11-15",
      amount: 30_000,
      payee: "Tres Amigos",
      categoryId: dining,
    });
    const payback = await add({
      date: "2031-11-16",
      amount: 21_700,
      payee: "Kelly Parker",
      categoryId: side,
    });
    await tie(payback, dinner);
    expect(await actuals("2031-11")).toMatchObject({ [dining]: 8300, [side]: 0 });
    await call(UNTIE, "DELETE", `/api/v1/budget/ties/${dinner}`, {
      principal: seed.admin,
      params: { id: dinner },
    });
    expect(await actuals("2031-11")).toMatchObject({ [dining]: 30_000, [side]: 21_700 });
  });

  it("BUD-10: nets one income over several expenses, in the order tied, and several incomes over one", async () => {
    const transfer = await add({
      date: "2031-11-12",
      amount: 10_000,
      payee: "Kelly",
      categoryId: side,
    });
    const dinner = await add({
      date: "2031-11-10",
      amount: 6000,
      payee: "Dinner",
      categoryId: dining,
    });
    const cinema = await add({
      date: "2031-11-11",
      amount: 7000,
      payee: "Cinema",
      categoryId: dining,
    });
    await tie(transfer, dinner);
    await tie(transfer, cinema);
    // 100 back pays the dinner's 60 and 40 of the cinema's 70: 30 of the 130 left, and none of the income.
    expect(await actuals("2031-11")).toMatchObject({ [dining]: 3000, [side]: 0 });
    const pat = await add({ date: "2031-11-13", amount: 2000, payee: "Pat", categoryId: side });
    const lunch = await add({
      date: "2031-11-14",
      amount: 1500,
      payee: "Lunch",
      categoryId: dining,
    });
    const sky = await add({ date: "2031-11-14", amount: 1000, payee: "Sky", categoryId: side });
    await tie(pat, lunch);
    await tie(sky, lunch);
    // The lunch's 15 is paid back by Pat's 20 (15 of it, 5 left as income), and Sky's 10 has nothing left to pay.
    expect(await actuals("2031-11")).toMatchObject({ [dining]: 3000, [side]: 500 + 1000 });
  });

  it("BUD-10: counts a dinner paid back in full as 0, and an income's excess as income", async () => {
    const dinner = await add({
      date: "2031-11-15",
      amount: 30_000,
      payee: "Tres Amigos",
      categoryId: dining,
    });
    const payback = await add({
      date: "2031-11-16",
      amount: 40_000,
      payee: "Kelly Parker",
      categoryId: side,
    });
    await tie(payback, dinner);
    expect(await actuals("2031-11")).toMatchObject({ [dining]: 0, [side]: 10_000 });
  });

  it("BUD-10: nets a bill's parts in proportion", async () => {
    const bill = await add({
      date: "2031-11-15",
      amount: 30_000,
      payee: "Market",
      parts: [
        { categoryId: dining, amount: 20_000 },
        { categoryId: groceries, amount: 10_000 },
      ],
    });
    const payback = await add({
      date: "2031-11-16",
      amount: 15_000,
      payee: "Kelly Parker",
      categoryId: side,
    });
    await tie(payback, bill);
    expect(await actuals("2031-11")).toMatchObject({
      [dining]: 10_000,
      [groceries]: 5000,
      [side]: 0,
    });
  });

  it("BUD-10: nets only the payer's own share of a split, leaving Sam's in full", async () => {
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
      amount: 21_700,
      payee: "Kelly Parker",
      categoryId: side,
    });
    await tie(payback, dinner);
    // Jo's 150 is paid back in full; 67 of the 217 stays income.
    expect(await actuals("2031-11")).toMatchObject({ [dining]: 0, [side]: 6700 });
    expect(await actuals("2031-11", seed.adult)).toMatchObject({ [dining]: 15_000 });
  });

  it("BUD-10: nets each side in its own month, in the year too", async () => {
    const dinner = await add({
      date: "2031-11-28",
      amount: 30_000,
      payee: "Tres Amigos",
      categoryId: dining,
    });
    const payback = await add({
      date: "2031-12-02",
      amount: 21_700,
      payee: "Kelly Parker",
      categoryId: side,
    });
    await tie(payback, dinner);
    expect((await actuals("2031-11"))[dining]).toBe(8300);
    expect((await actuals("2031-12"))[side]).toBe(0);
    const id = budgets[jo] ?? "";
    const response = await call(YEAR, "GET", `/api/v1/budgets/${id}/year?year=2031`, {
      principal: seed.admin,
      params: { id },
    });
    const year = budgetYearSchema.parse(await response.json());
    const months = (categoryId: string) =>
      year.categories.find((line) => line.categoryId === categoryId)?.months ?? [];
    expect(months(dining)[10]).toBe(8300);
    expect(months(side)[11]).toBe(0);
  });
});
