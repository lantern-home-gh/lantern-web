// route.int.test.ts: the household's merchants: who may list and change them, and merging and archiving
// them, never telling anyone's spending.

// Also their names, patterns, proportions, each adult's own split, and transactions naming one.

// Covers GET and POST /api/v1/budget/merchants, PATCH /budget/merchants/:id, PUT .../split, and POST .../merge, with
// POST /budget/entries naming a merchant.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import {
  budgetEntrySchema,
  budgetMerchantSchema,
  budgetMerchantsResponseSchema,
  newUuidv7,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { PATCH } from "./[id]/route";
import { POST as MERGE } from "./[id]/merge/route";
import { PUT as SPLIT } from "./[id]/split/route";
import { POST as ENTRY } from "../entries/route";
import { call, seedHousehold, type Seed } from "../../members/test-support";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const db = getDb();
let seed: Seed;
let groceries: string;
let shopping: string;
let salary: string;

/**
 * Adds a merchant through the route.
 *
 * @param principal - Who adds it.
 * @param body - The merchant.
 * @returns The response.
 */
function add(principal: Principal, body: object) {
  return call(POST, "POST", "/api/v1/budget/merchants", { principal, body });
}

/**
 * The merchants as someone sees them.
 *
 * @param principal - Who reads.
 * @returns The list.
 */
async function listFor(principal: Principal) {
  const response = await call(GET, "GET", "/api/v1/budget/merchants", { principal });
  expect(response.status).toBe(200);
  return budgetMerchantsResponseSchema.parse(await response.json()).merchants;
}

/**
 * Adds a transaction an adult paid, through the route.
 *
 * @param principal - The payer.
 * @param merchantId - The merchant it names.
 * @returns The response.
 */
function spend(principal: Principal, merchantId: string) {
  return call(ENTRY, "POST", "/api/v1/budget/entries", {
    principal,
    body: {
      id: newUuidv7(),
      date: "2031-03-02",
      amount: 4_000,
      payee: "COSTCO WHSE #0456",
      categoryId: groceries,
      merchantId,
    },
  });
}

beforeAll(async () => {
  seed = await seedHousehold();
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  const category = async (kind: "income" | "expense", name: string) =>
    (await db.budgetCategory.create({ data: { kind, name } })).id;
  groceries = await category("expense", "Groceries");
  shopping = await category("expense", "Shopping");
  salary = await category("income", "Salary");
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budget/merchants", () => {
  it("BUD-9: refuses a child, the contributor, and displays, elevated too, and answers 409 while the budget is off", async () => {
    const merchant = budgetMerchantSchema.parse(
      await (await add(seed.admin, { name: "Refusals" })).json(),
    );
    for (const principal of [seed.child, seed.contributor, seed.display, seed.elevatedAdmin]) {
      expect((await call(GET, "GET", "/api/v1/budget/merchants", { principal })).status).toBe(403);
      expect((await add(principal, { name: "Nope" })).status).toBe(403);
      const params = { id: merchant.id };
      expect(
        (await call(PATCH, "PATCH", "/x", { principal, params, body: { name: "Nope" } })).status,
      ).toBe(403);
      expect(
        (await call(SPLIT, "PUT", "/x", { principal, params, body: { split: null } })).status,
      ).toBe(403);
      expect(
        (await call(MERGE, "POST", "/x", { principal, params, body: { into: newUuidv7() } }))
          .status,
      ).toBe(403);
    }
    await db.household.updateMany({ data: { settings: { budget: false, budgetCurrency: "GBP" } } });
    const off = await call(GET, "GET", "/api/v1/budget/merchants", { principal: seed.adult });
    expect(off.status).toBe(409);
    await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  });

  it("BUD-9: adds a household merchant every adult sees, its split the adder's own, audited but for the split", async () => {
    const made = await add(seed.adult, {
      name: "Costco",
      patterns: [
        { kind: "exact", pattern: "  COSTCO   WHSE " },
        { kind: "contains", pattern: "costco" },
      ],
      parts: [
        { categoryId: groceries, share: 8000 },
        { categoryId: shopping, share: 2000 },
      ],
      split: { mode: "equal", others: [{ memberId: seed.ids.admin }] },
    });
    expect(made.status).toBe(201);
    const costco = budgetMerchantSchema.parse(await made.json());
    expect(costco).toMatchObject({
      name: "Costco",
      archived: false,
      parts: [
        { categoryId: groceries, share: 8000 },
        { categoryId: shopping, share: 2000 },
      ],
      split: { mode: "equal", others: [{ memberId: seed.ids.admin }] },
    });
    expect(costco.aliases.map((alias) => [alias.kind, alias.pattern])).toEqual([
      ["exact", "costco whse"],
      ["contains", "costco"],
    ]);
    // The admin sees the same merchant, but not the adult's split.
    const seen = (await listFor(seed.admin)).find((merchant) => merchant.id === costco.id);
    expect(seen).toMatchObject({ name: "Costco", split: null });
    // Setting one's own split isn't audited; adding the merchant is.
    await call(SPLIT, "PUT", "/x", {
      principal: seed.admin,
      params: { id: costco.id },
      body: { split: { mode: "percent", others: [{ memberId: seed.ids.adult, percent: 25 }] } },
    });
    const audits = await db.auditLog.findMany({ where: { entityId: costco.id } });
    expect(audits.map((audit) => audit.action)).toEqual(["budget.merchant.create"]);
    expect(
      (await listFor(seed.adult)).find((merchant) => merchant.id === costco.id)?.split,
    ).toEqual({ mode: "equal", others: [{ memberId: seed.ids.admin }] });
  });

  it("BUD-9: refuses a name taken ignoring case, another merchant's words, and proportions or splits that don't hold", async () => {
    await add(seed.adult, {
      name: "Corner Market",
      patterns: [{ kind: "contains", pattern: "Corner" }],
    });
    const refused = async (body: object, status: number, code: string) => {
      const response = await add(seed.adult, body);
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ code });
    };
    await refused({ name: "corner MARKET" }, 409, "merchant_exists");
    await refused(
      { name: "Other", patterns: [{ kind: "contains", pattern: "corner" }] },
      409,
      "alias_exists",
    );
    await refused(
      { name: "Other", patterns: [{ kind: "regex", pattern: "(" }] },
      422,
      "invalid_pattern",
    );
    await refused(
      { name: "Other", parts: [{ categoryId: groceries, share: 5000 }] },
      422,
      "shares_total",
    );
    await refused(
      {
        name: "Other",
        parts: [
          { categoryId: groceries, share: 5000 },
          { categoryId: salary, share: 5000 },
        ],
      },
      422,
      "mixed_kinds",
    );
    await refused(
      { name: "Other", split: { mode: "equal", others: [{ memberId: seed.ids.adult }] } },
      422,
      "not_an_adult",
    );
    await refused(
      { name: "Other", split: { mode: "equal", others: [{ memberId: seed.ids.child }] } },
      422,
      "not_an_adult",
    );
  });

  it("BUD-9: lists a learned alias only to the adult who taught it", async () => {
    const merchant = budgetMerchantSchema.parse(
      await (await add(seed.admin, { name: "Greenleaf" })).json(),
    );
    await db.budgetMerchantAlias.create({
      data: {
        merchantId: merchant.id,
        kind: "exact",
        pattern: "greenleaf bristol",
        learned: true,
        addedByMemberId: seed.ids.admin,
      },
    });
    const patterns = async (principal: Principal) =>
      (await listFor(principal))
        .find((each) => each.id === merchant.id)
        ?.aliases.map((alias) => alias.pattern);
    expect(await patterns(seed.admin)).toEqual(["greenleaf bristol"]);
    expect(await patterns(seed.adult)).toEqual([]);
  });

  it("BUD-9: renames, replaces patterns and proportions, keeping learned aliases", async () => {
    const merchant = budgetMerchantSchema.parse(
      await (
        await add(seed.adult, { name: "Fresh", patterns: [{ kind: "contains", pattern: "fresh" }] })
      ).json(),
    );
    await db.budgetMerchantAlias.create({
      data: {
        merchantId: merchant.id,
        kind: "exact",
        pattern: "fresh fields bath",
        learned: true,
        addedByMemberId: seed.ids.adult,
      },
    });
    const response = await call(PATCH, "PATCH", "/x", {
      principal: seed.admin,
      params: { id: merchant.id },
      body: {
        name: "Fresh Fields",
        patterns: [{ kind: "contains", pattern: "fresh fields" }],
        parts: [{ categoryId: groceries, share: 10_000 }],
      },
    });
    expect(response.status).toBe(200);
    expect(budgetMerchantSchema.parse(await response.json())).toMatchObject({
      name: "Fresh Fields",
      parts: [{ categoryId: groceries, share: 10_000 }],
    });
    const aliases = await db.budgetMerchantAlias.findMany({ where: { merchantId: merchant.id } });
    expect(aliases.map((alias) => alias.pattern).sort()).toEqual([
      "fresh fields",
      "fresh fields bath",
    ]);
  });

  it("BUD-9: names a merchant on a transaction, and refuses an archived one until it's brought back", async () => {
    const merchant = budgetMerchantSchema.parse(
      await (await add(seed.adult, { name: "Metro" })).json(),
    );
    const named = await spend(seed.adult, merchant.id);
    expect(named.status).toBe(201);
    expect(budgetEntrySchema.parse(await named.json())).toMatchObject({
      merchantId: merchant.id,
      payee: "COSTCO WHSE #0456",
    });
    const archived = await call(PATCH, "PATCH", "/x", {
      principal: seed.adult,
      params: { id: merchant.id },
      body: { archived: true },
    });
    expect(budgetMerchantSchema.parse(await archived.json()).archived).toBe(true);
    const refused = await spend(seed.adult, merchant.id);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ code: "unknown_merchant" });
    await call(PATCH, "PATCH", "/x", {
      principal: seed.adult,
      params: { id: merchant.id },
      body: { archived: false },
    });
    expect((await spend(seed.adult, merchant.id)).status).toBe(201);
  });

  // An adult merging two merchants moves another adult's transactions too, and learns nothing about them.
  it("BUD-9: merges every adult's transactions and the aliases into the merchant kept, answering no count", async () => {
    const kept = budgetMerchantSchema.parse(
      await (
        await add(seed.admin, { name: "Shell", parts: [{ categoryId: shopping, share: 10_000 }] })
      ).json(),
    );
    const merged = budgetMerchantSchema.parse(
      await (
        await add(seed.admin, {
          name: "Shell Garage",
          patterns: [{ kind: "contains", pattern: "shell garage" }],
          parts: [{ categoryId: groceries, share: 10_000 }],
          split: { mode: "equal", others: [{ memberId: seed.ids.adult }] },
        })
      ).json(),
    );
    const theirs = budgetEntrySchema.parse(await (await spend(seed.admin, merged.id)).json());
    const mine = budgetEntrySchema.parse(await (await spend(seed.adult, merged.id)).json());
    const response = await call(MERGE, "POST", "/x", {
      principal: seed.adult,
      params: { id: merged.id },
      body: { into: kept.id },
    });
    expect(response.status).toBe(200);
    const answer = (await response.json()) as Record<string, unknown>;
    expect(Object.keys(answer).sort()).toEqual([
      "aliases",
      "archived",
      "id",
      "name",
      "parts",
      "split",
    ]);
    expect(budgetMerchantSchema.parse(answer)).toMatchObject({
      id: kept.id,
      parts: [{ categoryId: shopping, share: 10_000 }],
    });
    for (const id of [theirs.id, mine.id]) {
      expect((await db.budgetEntry.findUniqueOrThrow({ where: { id } })).merchantId).toBe(kept.id);
    }
    expect(await db.budgetMerchant.findUnique({ where: { id: merged.id } })).toBeNull();
    const after = (await listFor(seed.admin)).find((merchant) => merchant.id === kept.id);
    expect(after?.aliases.map((alias) => alias.pattern)).toEqual(["shell garage"]);
    // The admin had no split for the kept one, so theirs for the merged one moved.
    expect(after?.split).toEqual({ mode: "equal", others: [{ memberId: seed.ids.adult }] });
    const self = await call(MERGE, "POST", "/x", {
      principal: seed.adult,
      params: { id: kept.id },
      body: { into: kept.id },
    });
    expect(self.status).toBe(422);
  });
});
