// route.int.test.ts: GET /api/v1/budgets/:id/month and /year: a budget's figures from its plans and shares, a month's
// own plan over every month's, and the Household view adding up one's own budget and those shared with one.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { budgetMonthSchema, budgetYearSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as MONTH } from "./route";
import { GET as YEAR } from "../year/route";
import { call, seedHousehold, type Seed } from "../../../members/test-support";
import { addTestEntry } from "../../../../../../../../../packages/core/src/budget/test-support";

vi.mock("@/server/principal", () => import("../../../members/test-support"));

const db = getDb();
let seed: Seed;
let ash: Principal;
let joBudget: string;
let samBudget: string;
let groceries: string;
let dining: string;
let salary: string;
let archived: string;

/**
 * Reads a month.
 *
 * @param id - The budget, or `household`.
 * @param monthText - The month.
 * @param principal - Who reads it; Jo unless given.
 * @returns The response.
 */
function month(id: string, monthText: string, principal: Principal = seed.admin) {
  return call(MONTH, "GET", `/api/v1/budgets/${id}/month?month=${monthText}`, {
    principal,
    params: { id },
  });
}

/**
 * A month's figures, read by Jo.
 *
 * @param id - The budget, or `household`.
 * @param monthText - The month.
 * @returns The figures, parsed.
 */
async function figures(id: string, monthText: string) {
  return budgetMonthSchema.parse(await (await month(id, monthText)).json());
}

/**
 * Adds a transaction straight to the database.
 *
 * @param paidBy - Who paid.
 * @param date - Its day.
 * @param shares - Whose budget each part counts in, with the category and amount.
 */
async function spend(paidBy: string, date: string, shares: [string, string, bigint][]) {
  await addTestEntry(
    db,
    {
      date: new Date(date),
      amount: shares.reduce((sum, [, , amount]) => sum + amount, 0n),
      paidByMemberId: paidBy,
    },
    [
      shares.map(([memberId, categoryId, amount]) => ({
        memberId,
        categoryId,
        amount,
        addedByMemberId: paidBy,
      })),
    ].flat(),
  );
}

beforeAll(async () => {
  seed = await seedHousehold();
  const jo = seed.ids.admin;
  const sam = seed.ids.adult;
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  ash = {
    kind: "user",
    userId: "user-ash",
    memberId: (await db.member.create({ data: { name: "Ash", color: "teal", role: "adult" } })).id,
    role: "adult",
  };
  joBudget = (await db.budget.create({ data: { memberId: jo } })).id;
  // Sam shares their budget with Jo; Jo shares with nobody.
  samBudget = (
    await db.budget.create({ data: { memberId: sam, viewers: { create: { memberId: jo } } } })
  ).id;
  [salary, groceries, dining, archived] = (
    await Promise.all([
      db.budgetCategory.create({ data: { kind: "income", name: "Salary", sortOrder: 0 } }),
      db.budgetCategory.create({ data: { kind: "expense", name: "Groceries", sortOrder: 0 } }),
      db.budgetCategory.create({ data: { kind: "expense", name: "Dining out", sortOrder: 1 } }),
      db.budgetCategory.create({
        data: { kind: "expense", name: "Old", sortOrder: 2, archivedAt: new Date("2031-01-01") },
      }),
    ])
  ).map((row) => row.id) as [string, string, string, string];
  await db.budgetPlan.createMany({
    data: [
      { budgetId: joBudget, categoryId: salary, amount: 400_000n },
      { budgetId: joBudget, categoryId: groceries, amount: 60_000n },
      { budgetId: joBudget, categoryId: groceries, month: new Date("2031-03-01"), amount: 70_000n },
      { budgetId: samBudget, categoryId: dining, amount: 5_000n },
    ],
  });
  await spend(jo, "2031-03-01", [[jo, salary, 400_000n]]);
  // 200.01 split with Sam, who filed their share under Dining out.
  await spend(jo, "2031-03-08", [
    [jo, groceries, 10_001n],
    [sam, dining, 10_000n],
  ]);
  await spend(jo, "2031-04-02", [[jo, groceries, 5_000n]]);
  await spend(sam, "2031-03-10", [[sam, dining, 3_000n]]);
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budgets/:id/month and /year", () => {
  it("BUD-6: works out a month from its plans, the month's own over every month's, and the shares in the budget", async () => {
    const march = await figures(joBudget, "2031-03");
    expect(march.month.toString()).toBe("2031-03");
    expect(
      march.categories.map(({ categoryId, planned, actual }) => [categoryId, planned, actual]),
    ).toEqual([
      [salary, 400_000, 400_000],
      [groceries, 70_000, 10_001],
      [dining, 0, 0],
    ]);
    expect(march.leftOver).toEqual({ planned: 330_000, actual: 389_999, difference: 59_999 });
    // April falls back to every month's plan.
    expect((await figures(joBudget, "2031-04")).categories[1]).toMatchObject({
      planned: 60_000,
      actual: 5_000,
    });
  });

  it("BUD-6: works out a year, and leaves out archived categories with nothing in them", async () => {
    const response = await call(YEAR, "GET", `/api/v1/budgets/${joBudget}/year?year=2031`, {
      principal: seed.admin,
      params: { id: joBudget },
    });
    const year = budgetYearSchema.parse(await response.json());
    expect(year.year).toBe(2031);
    expect(year.categories.map((line) => line.categoryId)).not.toContain(archived);
    const grocery = year.categories.find((line) => line.categoryId === groceries);
    expect(grocery).toMatchObject({
      total: 15_001,
      annualPlan: 60_000 * 11 + 70_000,
      average: 7_501,
    });
    expect(grocery?.months.slice(1, 5)).toEqual([0, 10_001, 5_000, 0]);
    expect(year.runningLeftOver.slice(1, 4)).toEqual([0, 389_999, 384_999]);
  });

  it("BUD-1: adds up one's own budget and those shared with one in the Household view", async () => {
    const household = await figures("household", "2031-03");
    expect(
      household.categories.map(({ categoryId, planned, actual }) => [categoryId, planned, actual]),
    ).toEqual([
      [salary, 400_000, 400_000],
      [groceries, 70_000, 10_001],
      [dining, 5_000, 13_000],
    ]);
    // Sam's Household view is their own budget alone: Jo shares nothing with them.
    const sams = await month("household", "2031-03", seed.adult);
    expect(budgetMonthSchema.parse(await sams.json()).income.actual).toBe(0);
  });

  it("BUD-1: lets the owner and viewers read, and nobody else", async () => {
    expect((await month(samBudget, "2031-03")).status).toBe(200);
    expect((await month(joBudget, "2031-03", seed.adult)).status).toBe(404);
    expect((await month(joBudget, "2031-03", ash)).status).toBe(404);
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await month("household", "2031-03", principal)).status).toBe(403);
    }
    expect((await month("not-a-budget", "2031-03")).status).toBe(400);
  });
});
