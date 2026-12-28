// route.int.test.ts: the statement import routes: importing chosen lines, listing accounts and imports, and undoing
// an import, for adults and admins only, while the budget is on.

// Covers GET and POST /api/v1/budget/imports and DELETE /api/v1/budget/imports/:id. Importing the banks' fixture
// files end to end is in packages/core/src/budget/imports.int.test.ts.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import {
  budgetImportResultSchema,
  budgetImportsResponseSchema,
  type NewBudgetImportBody,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { DELETE } from "./[id]/route";
import { call, seedHousehold, type Seed } from "../../members/test-support";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const db = getDb();
let seed: Seed;
let groceries: string;

/**
 * Two coffees on the same day and a refund, as a file's lines.
 *
 * @returns The import's body.
 */
function coffees(): NewBudgetImportBody {
  const line = { date: "2031-03-02", payee: "CORNER CAFE", note: null, categoryId: groceries };
  return {
    account: { name: "Current account" },
    mapping: {
      headerRow: 0,
      date: 0,
      dateFormat: "DD/MM/YYYY",
      payee: 1,
      note: null,
      amount: { kind: "signed", column: 2, spending: "negative" },
      decimal: ".",
    },
    fileName: "march.csv",
    lines: [
      { ...line, amount: -320, occurrence: 0 },
      { ...line, amount: -320, occurrence: 1 },
      { ...line, amount: 320, occurrence: 0 },
    ],
  };
}

beforeAll(async () => {
  seed = await seedHousehold();
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  groceries = (await db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } })).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budget/imports", () => {
  it("BUD-7: imports the lines once, lists the account and import, and undoes it", async () => {
    const made = await call(POST, "POST", "/api/v1/budget/imports", {
      principal: seed.adult,
      body: coffees(),
    });
    expect(made.status).toBe(201);
    const result = budgetImportResultSchema.parse(await made.json());
    expect(result.import).toMatchObject({ fileName: "march.csv", added: 3, skipped: 0 });
    const again = await call(POST, "POST", "/api/v1/budget/imports", {
      principal: seed.adult,
      body: { ...coffees(), account: { id: result.account.id } },
    });
    expect(budgetImportResultSchema.parse(await again.json()).import).toMatchObject({
      added: 0,
      skipped: 3,
    });
    const listed = budgetImportsResponseSchema.parse(
      await (await call(GET, "GET", "/api/v1/budget/imports", { principal: seed.adult })).json(),
    );
    expect(listed.accounts.map((account) => account.name)).toEqual(["Current account"]);
    expect(listed.imports).toHaveLength(2);
    // Undoing twice answers 204 both times; the admin can't see or undo the adult's.
    const path = `/api/v1/budget/imports/${result.import.id}`;
    const params = { id: result.import.id };
    expect((await call(DELETE, "DELETE", path, { principal: seed.admin, params })).status).toBe(
      404,
    );
    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect((await call(DELETE, "DELETE", path, { principal: seed.adult, params })).status).toBe(
        204,
      );
    }
    expect(await db.budgetEntry.count({ where: { importId: result.import.id } })).toBe(0);
    const audits = await db.auditLog.findMany({ where: { entity: "budget_import" } });
    expect(audits.map((audit) => audit.action).sort()).toEqual([
      "budget.import",
      "budget.import",
      "budget.undo_import",
    ]);
  });

  it("BUD-7: refuses a zero amount, an unknown category, and someone else's account", async () => {
    const body = coffees();
    const zero = { ...body, lines: [{ ...body.lines[0], amount: 0 }] };
    expect(
      (await call(POST, "POST", "/api/v1/budget/imports", { principal: seed.adult, body: zero }))
        .status,
    ).toBe(400);
    const unknown = {
      ...body,
      lines: [{ ...body.lines[0], categoryId: "0190f3a0-0000-7000-8000-00000000dead" }],
    };
    expect(
      (await call(POST, "POST", "/api/v1/budget/imports", { principal: seed.adult, body: unknown }))
        .status,
    ).toBe(404);
    const { accounts } = budgetImportsResponseSchema.parse(
      await (await call(GET, "GET", "/api/v1/budget/imports", { principal: seed.adult })).json(),
    );
    const theirs = { ...body, account: { id: accounts[0]?.id ?? "" } };
    expect(
      (await call(POST, "POST", "/api/v1/budget/imports", { principal: seed.admin, body: theirs }))
        .status,
    ).toBe(404);
  });

  it("BUD-7: refuses children, the contributor, and displays, and answers 409 while the budget is off", async () => {
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/budget/imports", { principal })).status).toBe(403);
      expect(
        (await call(POST, "POST", "/api/v1/budget/imports", { principal, body: coffees() })).status,
      ).toBe(403);
    }
    await db.household.updateMany({ data: { settings: { budget: false, budgetCurrency: "GBP" } } });
    expect(
      (await call(GET, "GET", "/api/v1/budget/imports", { principal: seed.adult })).status,
    ).toBe(409);
    await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  });
});
