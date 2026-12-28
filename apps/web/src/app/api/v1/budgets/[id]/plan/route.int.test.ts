// route.int.test.ts: GET /api/v1/budgets/:id/plan and PUT /api/v1/budgets/:id/plan/:categoryId: an adult's plan, every
// month or one month only, read by the budget's viewers and written by its owner alone.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { budgetPlanSchema, type BudgetPlanBodyInput } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { PUT } from "./[categoryId]/route";
import { call, seedHousehold, type Seed } from "../../../members/test-support";

vi.mock("@/server/principal", () => import("../../../members/test-support"));

const db = getDb();
let seed: Seed;
let ash: Principal;
let budgetId: string;
let groceries: string;
let salary: string;
let archived: string;

/**
 * Reads a month's plan.
 *
 * @param month - The month, `YYYY-MM`.
 * @param principal - Who reads it; the owner unless given.
 * @returns The response.
 */
function read(month: string, principal: Principal = seed.admin) {
  return call(GET, "GET", `/api/v1/budgets/${budgetId}/plan?month=${month}`, {
    principal,
    params: { id: budgetId },
  });
}

/**
 * Writes one category's plan.
 *
 * @param categoryId - The category.
 * @param body - The amount, expression, and month.
 * @param principal - Who writes it; the owner unless given.
 * @returns The response.
 */
function write(categoryId: string, body: BudgetPlanBodyInput, principal: Principal = seed.admin) {
  return call(PUT, "PUT", `/api/v1/budgets/${budgetId}/plan/${categoryId}`, {
    principal,
    params: { id: budgetId, categoryId },
    body,
  });
}

/**
 * A month's plan for one category, read by the owner.
 *
 * @param month - The month.
 * @param categoryId - The category.
 * @returns Its row, or undefined without a plan.
 */
async function planFor(month: string, categoryId: string) {
  const plan = budgetPlanSchema.parse(await (await read(month)).json());
  return plan.plans.find((row) => row.categoryId === categoryId);
}

beforeAll(async () => {
  seed = await seedHousehold();
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  const member = await db.member.create({
    data: { name: "Ash", color: "teal", role: "adult", sortOrder: 4 },
  });
  ash = { kind: "user", userId: "user-ash", memberId: member.id, role: "adult" };
  const budget = await db.budget.create({
    data: { memberId: seed.ids.admin, viewers: { create: { memberId: seed.ids.adult } } },
  });
  budgetId = budget.id;
  const rows = await Promise.all([
    db.budgetCategory.create({ data: { kind: "expense", name: "Groceries", sortOrder: 0 } }),
    db.budgetCategory.create({ data: { kind: "income", name: "Salary", sortOrder: 0 } }),
    db.budgetCategory.create({
      data: { kind: "expense", name: "Old", sortOrder: 1, archivedAt: new Date() },
    }),
  ]);
  [groceries, salary, archived] = rows.map((row) => row.id) as [string, string, string];
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budgets/:id/plan", () => {
  it("BUD-2: plans every month, and one month over it, which clears back to every month", async () => {
    expect((await write(groceries, { amount: 45_000, expression: "450" })).status).toBe(200);
    const override = await write(groceries, {
      amount: 60_000,
      expression: "450+150",
      month: "2031-03",
    });
    expect(budgetPlanSchema.parse(await override.json()).month.toString()).toBe("2031-03");

    expect(await planFor("2031-03", groceries)).toEqual({
      categoryId: groceries,
      amount: 60_000,
      everyMonth: { amount: 45_000, expression: "450" },
      month: { amount: 60_000, expression: "450+150" },
    });
    expect(await planFor("2031-04", groceries)).toMatchObject({ amount: 45_000, month: null });

    expect((await write(groceries, { amount: null, month: "2031-03" })).status).toBe(200);
    expect(await planFor("2031-03", groceries)).toMatchObject({ amount: 45_000, month: null });
    expect(await db.auditLog.count({ where: { action: "budget.plan" } })).toBe(3);
  });

  it("BUD-2: keeps the arithmetic typed, which must come to the amount in the household's currency", async () => {
    expect((await write(salary, { amount: 2126, expression: "12.93+100/12" })).status).toBe(200);
    expect(await planFor("2031-03", salary)).toMatchObject({
      everyMonth: { amount: 2126, expression: "12.93+100/12" },
    });
    for (const body of [
      { amount: 100, expression: "2" },
      { amount: 100, expression: "one pound" },
    ]) {
      const response = await write(salary, body);
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({ code: "expression_mismatch" });
    }
  });

  it("BUD-2: refuses an archived category's new plan and an unknown category, and a month that isn't one", async () => {
    const old = await write(archived, { amount: 1000 });
    expect(old.status).toBe(422);
    expect(await old.json()).toMatchObject({ code: "archived_category" });
    // Clearing one is fine: nothing new is planned.
    expect((await write(archived, { amount: null })).status).toBe(200);
    expect((await write("0190f3a0-0000-7000-8000-00000000dead", { amount: 1 })).status).toBe(404);
    expect((await read("2031-13")).status).toBe(400);
    expect((await write(groceries, { amount: -1 })).status).toBe(400);
  });

  it("BUD-1: lets a viewer read but not write, and tells anyone else the budget doesn't exist", async () => {
    expect((await read("2031-03", seed.adult)).status).toBe(200);
    const viewer = await write(groceries, { amount: 1 }, seed.adult);
    expect(viewer.status).toBe(403);
    expect(await viewer.json()).toMatchObject({ code: "read_only" });
    expect((await read("2031-03", ash)).status).toBe(404);
    expect((await write(groceries, { amount: 1 }, ash)).status).toBe(404);
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await read("2031-03", principal)).status).toBe(403);
      expect((await write(groceries, { amount: 1 }, principal)).status).toBe(403);
    }
  });
});
