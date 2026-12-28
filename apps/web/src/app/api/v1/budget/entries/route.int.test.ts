// route.int.test.ts: the transactions routes: added once whatever the replays, changed by their payer alone, and read
// a month at a time by a budget's owner and viewers.

// Covers POST /api/v1/budget/entries, PATCH and DELETE /api/v1/budget/entries/:id, and GET /api/v1/budgets/:id/entries.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import {
  budgetEntriesResponseSchema,
  budgetEntrySchema,
  type NewBudgetEntryBody,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { DELETE, PATCH } from "./[id]/route";
import { GET } from "../../budgets/[id]/entries/route";
import { call, seedHousehold, type Seed } from "../../members/test-support";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const db = getDb();
let seed: Seed;
let ash: Principal;
let budgetId: string;
let groceries: string;
let dining: string;
let salary: string;
let old: string;

const TESCO = "0190f3a0-0000-7000-8000-000000000e01";

/**
 * Adds a transaction through the route.
 *
 * @param body - The transaction.
 * @param principal - Who paid; the admin unless given.
 * @returns The response.
 */
function add(body: NewBudgetEntryBody, principal: Principal = seed.admin) {
  return call(POST, "POST", "/api/v1/budget/entries", { principal, body });
}

/**
 * Changes a transaction through the route.
 *
 * @param id - The transaction.
 * @param body - What changes.
 * @param principal - Who changes it; the admin unless given.
 * @returns The response.
 */
function change(id: string, body: object, principal: Principal = seed.admin) {
  return call(PATCH, "PATCH", `/api/v1/budget/entries/${id}`, { principal, params: { id }, body });
}

/**
 * The admin's budget's transactions for a month.
 *
 * @param query - The query string after the month.
 * @param principal - Who reads; the admin unless given.
 * @returns The response.
 */
function list(query = "", principal: Principal = seed.admin) {
  return call(GET, "GET", `/api/v1/budgets/${budgetId}/entries?month=2031-03${query}`, {
    principal,
    params: { id: budgetId },
  });
}

/**
 * The payees of the admin's March, as listed.
 *
 * @param query - The query string after the month.
 * @returns The payees, in order.
 */
async function payees(query = "") {
  return budgetEntriesResponseSchema
    .parse(await (await list(query)).json())
    .entries.map((entry) => entry.payee);
}

beforeAll(async () => {
  seed = await seedHousehold();
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  const member = await db.member.create({
    data: { name: "Ash", color: "teal", role: "adult", sortOrder: 4 },
  });
  ash = { kind: "user", userId: "user-ash", memberId: member.id, role: "adult" };
  budgetId = (
    await db.budget.create({
      data: { memberId: seed.ids.admin, viewers: { create: { memberId: seed.ids.adult } } },
    })
  ).id;
  [groceries, dining, salary, old] = (
    await Promise.all([
      db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } }),
      db.budgetCategory.create({ data: { kind: "expense", name: "Dining out" } }),
      db.budgetCategory.create({ data: { kind: "income", name: "Salary" } }),
      db.budgetCategory.create({
        data: { kind: "expense", name: "Old", archivedAt: new Date("2031-01-01") },
      }),
    ])
  ).map((row) => row.id) as [string, string, string, string];
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budget/entries", () => {
  it("BUD-3: adds a transaction with the browser's id once, however often it's sent", async () => {
    const body = {
      id: TESCO,
      date: "2031-03-04",
      amount: 4250,
      payee: "Tesco",
      categoryId: groceries,
    };
    const first = await add(body);
    expect(first.status).toBe(201);
    const entry = budgetEntrySchema.parse(await first.json());
    expect(entry).toMatchObject({
      id: TESCO,
      amount: 4250,
      payee: "Tesco",
      note: null,
      paidByMemberId: seed.ids.admin,
      source: "typed",
      share: { memberId: seed.ids.admin, categoryId: groceries, amount: 4250 },
    });
    const replay = await add(body);
    expect(replay.status).toBe(200);
    expect(budgetEntrySchema.parse(await replay.json())).toEqual(entry);
    expect(await db.budgetShare.count({ where: { entryId: TESCO } })).toBe(1);
    // Someone else's add with the same id is a conflict, not a copy.
    const theirs = await add(body, seed.adult);
    expect(theirs.status).toBe(409);
    expect(await theirs.json()).toMatchObject({ code: "exists" });
  });

  it("BUD-3: takes refunds and income as the same rows, never a zero, an archived, or an unknown category", async () => {
    expect(
      (await add({ date: "2031-03-06", amount: -1200, payee: "Refund", categoryId: groceries }))
        .status,
    ).toBe(201);
    expect(
      (await add({ date: "2031-03-01", amount: 250_000, payee: "Payroll", categoryId: salary }))
        .status,
    ).toBe(201);
    expect((await add({ date: "2031-03-05", amount: 0, categoryId: groceries })).status).toBe(400);
    const archived = await add({ date: "2031-03-05", amount: 100, categoryId: old });
    expect(archived.status).toBe(422);
    expect(await archived.json()).toMatchObject({ code: "archived_category" });
    expect(
      (
        await add({
          date: "2031-03-05",
          amount: 100,
          categoryId: "0190f3a0-0000-7000-8000-00000000dead",
        })
      ).status,
    ).toBe(404);
  });

  it("BUD-3: lists a month newest day first, by category and by words in the payee or note", async () => {
    await add({ date: "2031-04-01", amount: 999, payee: "Next month", categoryId: groceries });
    expect(await payees()).toEqual(["Refund", "Tesco", "Payroll"]);
    expect(await payees(`&category=${salary}`)).toEqual(["Payroll"]);
    expect(await payees("&q=tes")).toEqual(["Tesco"]);
    // A viewer reads it too; an adult it isn't shared with is told it doesn't exist; a child is refused.
    expect((await list("", seed.adult)).status).toBe(200);
    expect((await list("", ash)).status).toBe(404);
    expect((await list("", seed.child)).status).toBe(403);
  });

  it("BUD-3: lets the payer alone change and delete a transaction, a delete twice too", async () => {
    const changed = await change(TESCO, { amount: 5000, categoryId: dining, note: "Dinner" });
    expect(budgetEntrySchema.parse(await changed.json())).toMatchObject({
      amount: 5000,
      note: "Dinner",
      share: { categoryId: dining, amount: 5000 },
    });
    // Someone with no share in it is told it doesn't exist; someone with one who didn't pay is refused.
    expect((await change(TESCO, { amount: 1 }, ash)).status).toBe(404);
    const part = await db.budgetEntryPart.findFirstOrThrow({ where: { entryId: TESCO } });
    await db.budgetShare.create({
      data: {
        entryId: TESCO,
        partId: part.id,
        memberId: seed.ids.adult,
        categoryId: dining,
        amount: 0n,
        addedByMemberId: seed.ids.admin,
      },
    });
    const notPayer = await change(TESCO, { amount: 1 }, seed.adult);
    expect(notPayer.status).toBe(403);
    expect(await notPayer.json()).toMatchObject({ code: "payer_only" });

    const remove = () =>
      call(DELETE, "DELETE", `/api/v1/budget/entries/${TESCO}`, {
        principal: seed.admin,
        params: { id: TESCO },
      });
    expect((await remove()).status).toBe(204);
    expect((await remove()).status).toBe(204);
    expect(await payees()).toEqual(["Refund", "Payroll"]);
    expect((await change(TESCO, { amount: 1 })).status).toBe(404);
  });

  it("BUD-1: answers 409 budget_off while the budget is switched off", async () => {
    await db.household.updateMany({ data: { settings: { budget: false, budgetCurrency: "GBP" } } });
    expect((await add({ date: "2031-03-05", amount: 100, categoryId: groceries })).status).toBe(
      409,
    );
    expect((await list()).status).toBe(409);
    await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  });
});
