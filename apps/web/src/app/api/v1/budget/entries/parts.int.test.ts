// parts.int.test.ts: a bill across categories as one transaction: its parts checked and written, read in each budget,
// changed or kept, each part's share refiled and sent back alone, and the balances and month's figures by part.

// Covers POST and PATCH /api/v1/budget/entries with `parts`, GET /budgets/:id/entries and /month, PATCH
// /budget/shares/:id, POST .../send-back, and GET /budget/balances.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import {
  budgetBalancesResponseSchema,
  budgetEntriesResponseSchema,
  budgetEntrySchema,
  budgetMonthSchema,
  newUuidv7,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { PATCH } from "./[id]/route";
import { PATCH as REFILE } from "../shares/[id]/route";
import { POST as SEND_BACK } from "../shares/[id]/send-back/route";
import { GET as BALANCES } from "../balances/route";
import { GET as ENTRIES } from "../../budgets/[id]/entries/route";
import { GET as MONTH } from "../../budgets/[id]/month/route";
import { call, seedHousehold, type Seed } from "../../members/test-support";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const db = getDb();
let seed: Seed;
let groceries: string;
let household: string;
let dining: string;
let salary: string;
const budgets: Record<string, string> = {};

/**
 * Adds a transaction through the route, as the admin unless given.
 *
 * @param body - The transaction.
 * @param principal - Who pays.
 * @returns The response.
 */
function add(body: object, principal: Principal = seed.admin) {
  return call(POST, "POST", "/api/v1/budget/entries", {
    principal,
    body: { id: newUuidv7(), date: "2031-03-07", payee: "COSTCO WHSE", ...body },
  });
}

/**
 * Changes a transaction through the route, as the admin.
 *
 * @param id - The transaction.
 * @param body - What changes.
 * @returns The response.
 */
function change(id: string, body: object) {
  return call(PATCH, "PATCH", `/api/v1/budget/entries/${id}`, {
    principal: seed.admin,
    params: { id },
    body,
  });
}

/**
 * A budget's March transactions.
 *
 * @param principal - Whose budget, read by them.
 * @returns The transactions.
 */
async function entriesOf(principal: Principal) {
  const memberId = principal.kind === "user" ? (principal.memberId ?? "") : "";
  const id = budgets[memberId] ?? "";
  const response = await call(ENTRIES, "GET", `/api/v1/budgets/${id}/entries?month=2031-03`, {
    principal,
    params: { id },
  });
  return budgetEntriesResponseSchema.parse(await response.json()).entries;
}

/**
 * Costco's bill: £200, groceries £160 split equally with Sam, household £40 the admin's alone.
 *
 * @returns The body.
 */
function costco() {
  return {
    amount: 20_000,
    parts: [
      {
        categoryId: groceries,
        amount: 16_000,
        split: [
          { memberId: seed.ids.admin, amount: 8_000 },
          { memberId: seed.ids.adult, amount: 8_000 },
        ],
      },
      { categoryId: household, amount: 4_000 },
    ],
  };
}

beforeAll(async () => {
  seed = await seedHousehold();
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  const category = async (kind: "income" | "expense", name: string) =>
    (await db.budgetCategory.create({ data: { kind, name } })).id;
  groceries = await category("expense", "Groceries");
  household = await category("expense", "Household");
  dining = await category("expense", "Dining");
  salary = await category("income", "Salary");
  for (const memberId of [seed.ids.admin, seed.ids.adult]) {
    budgets[memberId] = (await db.budget.create({ data: { memberId } })).id;
  }
});

afterAll(async () => {
  await db.$disconnect();
});

describe("a bill across categories", () => {
  it("BUD-9: refuses parts that don't add up, against the total's sign, of two kinds, or beside the shorthand", async () => {
    const refused = async (body: object, code: string) => {
      const response = await add(body);
      expect(response.status).toBeGreaterThanOrEqual(400);
      if (code !== "") expect(await response.json()).toMatchObject({ code });
    };
    await refused({ ...costco(), amount: 19_999 }, "parts_total");
    await refused(
      {
        amount: 1_000,
        parts: [
          { categoryId: groceries, amount: 2_000 },
          { categoryId: household, amount: -1_000 },
        ],
      },
      "parts_total",
    );
    await refused(
      {
        amount: 2_000,
        parts: [
          { categoryId: groceries, amount: 1_000 },
          { categoryId: salary, amount: 1_000 },
        ],
      },
      "mixed_kinds",
    );
    // Parts in place of a category, never beside one: a 400 from the body's schema.
    await refused({ ...costco(), categoryId: groceries }, "");
  });

  it("BUD-9: writes one transaction, read in each budget with its share of each part", async () => {
    const made = await add(costco());
    expect(made.status).toBe(201);
    const bill = budgetEntrySchema.parse(await made.json());
    expect(bill.parts?.map((part) => [part.categoryId, part.amount, part.share?.amount])).toEqual([
      [groceries, 16_000, 8_000],
      [household, 4_000, 4_000],
    ]);
    // The older whole share: across the parts, under the largest one's category.
    expect(bill.share).toMatchObject({ amount: 12_000, categoryId: groceries });
    expect(bill.split).toEqual([
      { memberId: seed.ids.admin, amount: 12_000 },
      { memberId: seed.ids.adult, amount: 8_000 },
    ]);
    const sams = (await entriesOf(seed.adult)).find((entry) => entry.id === bill.id);
    expect(sams?.parts?.map((part) => part.share?.amount ?? null)).toEqual([8_000, null]);
    expect(sams?.parts?.every((part) => part.split === null)).toBe(true);
    expect(sams?.share).toMatchObject({ amount: 8_000 });

    // Each part counts in its own category in the month's figures.
    const id = budgets[seed.ids.admin] ?? "";
    const month = budgetMonthSchema.parse(
      await (
        await call(MONTH, "GET", `/api/v1/budgets/${id}/month?month=2031-03`, {
          principal: seed.admin,
          params: { id },
        })
      ).json(),
    );
    const actual = (categoryId: string) =>
      month.categories.find((line) => line.categoryId === categoryId)?.actual;
    expect([actual(groceries), actual(household)]).toEqual([8_000, 4_000]);

    // The balance is Sam's share of the groceries, one item for the bill.
    const balances = budgetBalancesResponseSchema.parse(
      await (
        await call(BALANCES, "GET", "/api/v1/budget/balances", { principal: seed.admin })
      ).json(),
    );
    const withSam = balances.balances.find((balance) => balance.memberId === seed.ids.adult);
    expect(withSam?.items.filter((item) => item.id === bill.id)).toEqual([
      expect.objectContaining({ amount: 8_000 }),
    ]);
  });

  it("BUD-9: keeps the parts through a memo, refuses a total alone, and replaces them when given", async () => {
    const bill = budgetEntrySchema.parse(await (await add(costco())).json());
    const memo = budgetEntrySchema.parse(await (await change(bill.id, { note: "Party" })).json());
    expect(memo.parts?.map((part) => part.id)).toEqual(bill.parts?.map((part) => part.id));
    const alone = await change(bill.id, { amount: 30_000 });
    expect(alone.status).toBe(422);
    expect(await alone.json()).toMatchObject({ code: "parts_total" });
    const replaced = budgetEntrySchema.parse(
      await (
        await change(bill.id, {
          amount: 25_000,
          parts: [
            { categoryId: groceries, amount: 20_000 },
            { categoryId: household, amount: 3_000 },
            { categoryId: dining, amount: 2_000 },
          ],
        })
      ).json(),
    );
    expect(replaced.parts?.map((part) => [part.categoryId, part.amount])).toEqual([
      [groceries, 20_000],
      [household, 3_000],
      [dining, 2_000],
    ]);
    // The first part kept its row, and Sam's share of it went with the new split.
    expect(replaced.parts?.[0]?.id).toBe(bill.parts?.[0]?.id);
    expect(replaced.split).toEqual([{ memberId: seed.ids.admin, amount: 25_000 }]);
    // The shorthand makes it one part again.
    const one = budgetEntrySchema.parse(
      await (await change(bill.id, { categoryId: dining })).json(),
    );
    expect(one.parts?.map((part) => [part.categoryId, part.amount])).toEqual([[dining, 25_000]]);
  });

  it("BUD-9: refiles and sends back one part's share alone", async () => {
    const body = costco();
    const bill = budgetEntrySchema.parse(
      await (
        await add({
          ...body,
          parts: [
            body.parts[0],
            {
              categoryId: household,
              amount: 4_000,
              split: [
                { memberId: seed.ids.admin, amount: 1_000 },
                { memberId: seed.ids.adult, amount: 3_000 },
              ],
            },
          ],
        })
      ).json(),
    );
    const sams = (await entriesOf(seed.adult)).find((entry) => entry.id === bill.id);
    const [grocery, home] = sams?.parts ?? [];
    const groceryShare = grocery?.share?.id ?? "";
    const homeShare = home?.share?.id ?? "";
    const refiled = await call(REFILE, "PATCH", `/api/v1/budget/shares/${groceryShare}`, {
      principal: seed.adult,
      params: { id: groceryShare },
      body: { categoryId: dining },
    });
    expect(refiled.status).toBe(200);
    const after = budgetEntrySchema.parse(await refiled.json());
    expect(after.parts?.map((part) => part.share?.categoryId)).toEqual([dining, household]);
    // Sending back the household part's share returns it to the admin's share of that part alone.
    const sent = await call(SEND_BACK, "POST", `/api/v1/budget/shares/${homeShare}/send-back`, {
      principal: seed.adult,
      params: { id: homeShare },
    });
    expect(sent.status).toBe(204);
    const admins = (await entriesOf(seed.admin)).find((entry) => entry.id === bill.id);
    expect(admins?.parts?.map((part) => part.split)).toEqual([
      [
        { memberId: seed.ids.admin, amount: 8_000 },
        { memberId: seed.ids.adult, amount: 8_000 },
      ],
      [{ memberId: seed.ids.admin, amount: 4_000 }],
    ]);
  });

  it("BUD-9: still takes the one-part shorthand, as older bundles send it", async () => {
    const made = await add({ amount: 4_250, categoryId: groceries, payee: "Tesco" });
    expect(made.status).toBe(201);
    const entry = budgetEntrySchema.parse(await made.json());
    expect(entry.parts?.map((part) => [part.categoryId, part.amount])).toEqual([
      [groceries, 4_250],
    ]);
    expect(entry.share).toMatchObject({ categoryId: groceries, amount: 4_250 });
  });
});
