// route.int.test.ts: checking a statement's lines before importing: those imported before, those that may be a
// transaction entered another way, each taken by one line at most, and the merchant each names.

// Covers POST /api/v1/budget/imports/check.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { budgetImportCheckResponseSchema, budgetImportResultSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { POST as IMPORT } from "../route";
import { call, seedHousehold, type Seed } from "../../../members/test-support";
import { addTestEntry } from "../../../../../../../../../packages/core/src/budget/test-support";

vi.mock("@/server/principal", () => import("../../../members/test-support"));

const db = getDb();
let seed: Seed;
let groceries: string;

const MAPPING = {
  headerRow: 0,
  date: 0,
  dateFormat: "DD/MM/YYYY",
  payee: 1,
  note: null,
  amount: { kind: "signed", column: 2, spending: "negative" },
  decimal: ".",
} as const;

/** Two coffees on 2 March, the second a copy of the first, and a bigger shop on the 9th. */
const LINES = [
  { date: "2031-03-02", amount: -320, payee: "CORNER CAFE", note: null, occurrence: 0 },
  { date: "2031-03-02", amount: -320, payee: "CORNER CAFE", note: null, occurrence: 1 },
  { date: "2031-03-09", amount: -4_817, payee: "GREENLEAF", note: null, occurrence: 0 },
];

/**
 * Checks lines through the route.
 *
 * @param body - The account and lines.
 * @param principal - Who checks; the adult unless given.
 * @returns The response.
 */
function check(body: object, principal = seed.adult) {
  return call(POST, "POST", "/api/v1/budget/imports/check", { principal, body });
}

beforeAll(async () => {
  seed = await seedHousehold();
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  groceries = (await db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } })).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budget/imports/check", () => {
  it("BUD-7: marks a coffee typed the day before as one of the two, and the lines imported before", async () => {
    // A coffee the adult typed on the 1st, and the shop a week before: too far from the 9th. Typed spending is
    // positive, in its category's direction, where the statement's lines are negative (#1601).
    for (const [date, amount, payee] of [
      ["2031-03-01", 320, "Cafe"],
      ["2031-03-02", 4_817, "Greenleaf"],
    ] as const) {
      await addTestEntry(
        db,
        {
          date: new Date(`${date}T00:00:00Z`),
          amount,
          payee,
          paidByMemberId: seed.ids.adult,
        },
        [
          {
            memberId: seed.ids.adult,
            categoryId: groceries,
            amount,
            addedByMemberId: seed.ids.adult,
          },
        ].flat(),
      );
    }
    const fresh = budgetImportCheckResponseSchema.parse(
      await (await check({ accountId: null, lines: LINES })).json(),
    );
    expect(fresh.lines.map((line) => line.imported)).toEqual([false, false, false]);
    expect(fresh.lines.map((line) => line.similar?.payee ?? null)).toEqual(["Cafe", null, null]);
    // Once the first coffee is imported, the check finds it, and the typed coffee answers for the second.
    const made = await call(IMPORT, "POST", "/api/v1/budget/imports", {
      principal: seed.adult,
      body: {
        account: { name: "Current account" },
        mapping: MAPPING,
        fileName: "march.csv",
        lines: [{ ...LINES[0], categoryId: groceries }],
      },
    });
    const { account } = budgetImportResultSchema.parse(await made.json());
    const after = budgetImportCheckResponseSchema.parse(
      await (await check({ accountId: account.id, lines: LINES })).json(),
    );
    expect(after.lines.map((line) => line.imported)).toEqual([true, false, false]);
    expect(after.lines.map((line) => line.similar?.payee ?? null)).toEqual([null, "Cafe", null]);
  });

  // #1827: payee rules became merchants, so the check answers a line's merchant: an exact alias before any pattern,
  // the longest pattern before a shorter one, never an archived merchant, with the importer's own split.
  it("BUD-9: answers each line's merchant, its category, and the importer's split, and an import files it", async () => {
    const merchant = async (
      name: string,
      pattern: string,
      kind: "exact" | "contains",
      archived = false,
    ) =>
      db.budgetMerchant.create({
        data: {
          name,
          nameKey: name.toLowerCase(),
          archivedAt: archived ? new Date() : null,
          aliases: { create: { kind, pattern, addedByMemberId: seed.ids.admin } },
          parts: { create: { categoryId: groceries, share: 10_000 } },
        },
      });
    const corner = await merchant("Corner Cafe", "corner cafe", "exact");
    await merchant("Any Cafe", "cafe", "contains");
    const green = await merchant("Greenleaf", "greenleaf", "contains");
    await merchant("Green", "green", "contains");
    // Archived, its exact alias would win if it matched at all.
    await merchant("Gone Leaf", "greenleaf", "exact", true);
    await db.budgetMerchantPreference.create({
      data: {
        merchantId: green.id,
        memberId: seed.ids.adult,
        split: { mode: "equal", others: [{ memberId: seed.ids.admin }] },
      },
    });
    const answer = budgetImportCheckResponseSchema.parse(
      await (
        await check({
          accountId: null,
          lines: [LINES[2], { ...LINES[0], date: "2031-04-02" }, { ...LINES[0], payee: "MYSTERY" }],
        })
      ).json(),
    );
    expect(answer.lines.map((line) => line.merchant?.name ?? null)).toEqual([
      "Greenleaf",
      "Corner Cafe",
      null,
    ]);
    expect(answer.lines[0]?.merchant).toMatchObject({
      id: green.id,
      categoryId: groceries,
      split: { mode: "equal", others: [{ memberId: seed.ids.admin }] },
    });
    // The bundles from before merchants still read it as a rule.
    expect(answer.lines[1]?.rule).toEqual({ id: corner.id, categoryId: groceries, split: null });
    const made = await call(IMPORT, "POST", "/api/v1/budget/imports", {
      principal: seed.adult,
      body: {
        account: { name: "Merchants' account" },
        mapping: MAPPING,
        fileName: "april.csv",
        lines: [{ ...LINES[2], date: "2031-04-09", categoryId: groceries, merchantId: green.id }],
      },
    });
    expect(made.status).toBe(201);
    const { import: imported } = budgetImportResultSchema.parse(await made.json());
    const entry = await db.budgetEntry.findFirstOrThrow({ where: { importId: imported.id } });
    expect(entry).toMatchObject({ merchantId: green.id, payee: "GREENLEAF" });
  });

  it("BUD-7: refuses an account that isn't the caller's, children, displays, and a budget that's off", async () => {
    const account = await db.budgetAccount.findFirstOrThrow({
      where: { memberId: seed.ids.adult },
    });
    expect((await check({ accountId: account.id, lines: LINES }, seed.admin)).status).toBe(404);
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await check({ accountId: null, lines: LINES }, principal)).status).toBe(403);
    }
    await db.household.updateMany({ data: { settings: { budget: false, budgetCurrency: "GBP" } } });
    expect((await check({ accountId: null, lines: LINES })).status).toBe(409);
  });
});
