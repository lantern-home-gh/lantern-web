// route.int.test.ts: /api/v1/budget/categories and /api/v1/budget/categories/:id: the household's budget categories,
// written by any adult, archived rather than deleted once something is filed under them, and left out of the charts.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { readFileSync } from "node:fs";
import { getDb, type Principal } from "@app/core";
import { budgetCategoriesResponseSchema, budgetCategorySchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { DELETE, PATCH } from "./[id]/route";
import { call, seedHousehold, type Seed } from "../../members/test-support";
import { addTestEntry } from "../../../../../../../../packages/core/src/budget/test-support";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const db = getDb();
let seed: Seed;

/**
 * Adds a category through the route.
 *
 * @param principal - Who adds it.
 * @param name - Its name.
 * @param kind - Its kind; expense unless given.
 * @returns The category.
 */
async function add(principal: Principal, name: string, kind: "income" | "expense" = "expense") {
  const response = await call(POST, "POST", "/api/v1/budget/categories", {
    principal,
    body: { kind, name },
  });
  expect(response.status).toBe(201);
  return budgetCategorySchema.parse(await response.json());
}

/**
 * The expense categories' names, in order.
 *
 * @returns The names.
 */
async function expenseNames() {
  const response = await call(GET, "GET", "/api/v1/budget/categories", { principal: seed.admin });
  return budgetCategoriesResponseSchema
    .parse(await response.json())
    .categories.filter((category) => category.kind === "expense")
    .map((category) => category.name);
}

beforeAll(async () => {
  seed = await seedHousehold();
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budget/categories", () => {
  it("BUD-1: answers 401 without credentials, 403 to a child, the contributor, and displays, and 409 while off", async () => {
    expect((await call(GET, "GET", "/api/v1/budget/categories")).status).toBe(401);
    const elevated: Principal = {
      kind: "device-elevated",
      deviceId: "0190f3a0-0000-7000-8000-0000000000d1",
      memberId: seed.ids.admin,
      role: "admin",
    };
    for (const principal of [seed.child, seed.contributor, seed.display, elevated]) {
      expect((await call(GET, "GET", "/api/v1/budget/categories", { principal })).status).toBe(403);
      const write = await call(POST, "POST", "/api/v1/budget/categories", {
        principal,
        body: { kind: "expense", name: "Pets" },
      });
      expect(write.status).toBe(403);
    }
    await db.household.updateMany({ data: { settings: { budget: false, budgetCurrency: "GBP" } } });
    const off = await call(GET, "GET", "/api/v1/budget/categories", { principal: seed.admin });
    expect(off.status).toBe(409);
    expect(await off.json()).toMatchObject({ code: "budget_off" });
    await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  });

  it("BUD-2: lets any adult add, rename, and reorder a kind's categories", async () => {
    const pets = await add(seed.admin, "Pets");
    const gym = await add(seed.adult, "Gym");
    const kids = await add(seed.adult, "Kids");
    expect([pets.sortOrder, gym.sortOrder, kids.sortOrder]).toEqual([0, 1, 2]);
    // An income category is numbered among incomes alone.
    expect((await add(seed.adult, "Salary", "income")).sortOrder).toBe(0);

    const moved = await call(PATCH, "PATCH", `/api/v1/budget/categories/${kids.id}`, {
      principal: seed.adult,
      params: { id: kids.id },
      body: { sortOrder: 0, name: "Children", emoji: "🧒" },
    });
    expect(budgetCategorySchema.parse(await moved.json())).toMatchObject({
      name: "Children",
      emoji: "🧒",
      sortOrder: 0,
    });
    expect(await expenseNames()).toEqual(["Children", "Pets", "Gym"]);
    expect(await db.auditLog.count({ where: { entity: "budget_category" } })).toBe(5);

    const unknown = "0190f3a0-0000-7000-8000-00000000dead";
    const missing = await call(PATCH, "PATCH", `/api/v1/budget/categories/${unknown}`, {
      principal: seed.admin,
      params: { id: unknown },
      body: { name: "Nothing" },
    });
    expect(missing.status).toBe(404);
  });

  it("BUD-2: deletes a category nothing is filed under, plans and all, and archives one with transactions", async () => {
    const [budget, unused, planned, filed] = await Promise.all([
      db.budget.create({ data: { memberId: seed.ids.admin } }),
      add(seed.admin, "Unused"),
      add(seed.admin, "Planned"),
      add(seed.admin, "Filed"),
    ]);
    await db.budgetPlan.create({
      data: { budgetId: budget.id, categoryId: planned.id, amount: 5000n },
    });
    await addTestEntry(
      db,
      {
        date: new Date("2031-03-01"),
        amount: 1200n,
        paidByMemberId: seed.ids.admin,
        // A deleted transaction still keeps its category from going: it's the household's until purged.
        deletedAt: new Date("2031-03-02"),
      },
      [
        {
          memberId: seed.ids.admin,
          categoryId: filed.id,
          amount: 1200n,
          addedByMemberId: seed.ids.admin,
        },
      ].flat(),
    );
    const remove = (id: string) =>
      call(DELETE, "DELETE", `/api/v1/budget/categories/${id}`, {
        principal: seed.adult,
        params: { id },
      });
    for (const category of [unused, planned]) {
      const response = await remove(category.id);
      expect(await response.json()).toEqual({ archived: false });
      expect(await db.budgetCategory.count({ where: { id: category.id } })).toBe(0);
    }
    expect(await db.budgetPlan.count({ where: { budgetId: budget.id } })).toBe(0);
    expect(await (await remove(filed.id)).json()).toEqual({ archived: true });
    expect(await db.budgetCategory.findUnique({ where: { id: filed.id } })).toMatchObject({
      archivedAt: expect.any(Date) as Date,
    });
    // The kind is numbered again with no gaps, archived categories keeping their places.
    expect(await expenseNames()).toEqual(["Children", "Pets", "Gym", "Filed"]);

    // Brought back, it's offered again.
    const back = await call(PATCH, "PATCH", `/api/v1/budget/categories/${filed.id}`, {
      principal: seed.admin,
      params: { id: filed.id },
      body: { archived: false },
    });
    expect(budgetCategorySchema.parse(await back.json()).archived).toBe(false);
  });
});

describe("leaving a category out of the charts", () => {
  // #1820: rent or a mortgage dwarfs every other category's bar, so a household leaves it out of the charts.
  it("BUD-6: draws a new category, and lets any adult leave it out and bring it back", async () => {
    const category = await add(seed.adult, "Mortgage");
    expect(category.inCharts).toBe(true);
    const patch = (principal: Principal, inCharts: boolean) =>
      call(PATCH, "PATCH", `/api/v1/budget/categories/${category.id}`, {
        principal,
        params: { id: category.id },
        body: { inCharts },
      });
    const out = await patch(seed.adult, false);
    expect(out.status).toBe(200);
    expect(budgetCategorySchema.parse(await out.json()).inCharts).toBe(false);
    const read = await call(GET, "GET", "/api/v1/budget/categories", { principal: seed.admin });
    expect(
      budgetCategoriesResponseSchema
        .parse(await read.json())
        .categories.find((each) => each.id === category.id)?.inCharts,
    ).toBe(false);
    expect(budgetCategorySchema.parse(await (await patch(seed.admin, true)).json()).inCharts).toBe(
      true,
    );
  });

  it("BUD-6: refuses a child and a display, with a PIN too", async () => {
    const category = await add(seed.adult, "Rent");
    const elevated: Principal = {
      kind: "device-elevated",
      deviceId: "0190f3a0-0000-7000-8000-0000000000d1",
      memberId: seed.ids.admin,
      role: "admin",
    };
    for (const principal of [seed.child, seed.display, elevated]) {
      const response = await call(PATCH, "PATCH", `/api/v1/budget/categories/${category.id}`, {
        principal,
        params: { id: category.id },
        body: { inCharts: false },
      });
      expect(response.status).toBe(403);
    }
    const row = await db.budgetCategory.findUniqueOrThrow({ where: { id: category.id } });
    expect(row.inCharts).toBe(true);
  });

  // The migration leaves out each household's rent or mortgage by the starter's house icon, so a renamed one is caught,
  // and nothing else: an income category with that icon, or a spending category with another, stays drawn.
  it("BUD-6: leaves out the spending category with the starter's house icon, whatever its name", async () => {
    const make = (name: string, kind: "income" | "expense", icon: string | null) =>
      db.budgetCategory.create({ data: { kind, name, icon, inCharts: true } });
    const renamed = await make("Miete", "expense", "house");
    const income = await make("Lodger", "income", "house");
    const other = await make("Pets", "expense", "heart");
    const sql = readFileSync(
      new URL(
        "../../../../../../../../packages/core/prisma/migrations/20261114180000_budget_category_in_charts/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
    // The migration's data step, as it ran over every household's categories.
    const update = sql.split("\n").find((line) => line.startsWith("UPDATE"));
    expect(update).toBeDefined();
    await db.$executeRawUnsafe(update ?? "");
    const inCharts = async (id: string) =>
      (await db.budgetCategory.findUniqueOrThrow({ where: { id } })).inCharts;
    expect(await inCharts(renamed.id)).toBe(false);
    expect(await inCharts(income.id)).toBe(true);
    expect(await inCharts(other.id)).toBe(true);
  });
});
