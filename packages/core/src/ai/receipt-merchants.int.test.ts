// receipt-merchants.int.test.ts: a receipt's payee matched to the household's merchants as it's read and as it's
// applied, the merchant's proportions starting the parts when the receipt gives none.

import { proposalsSchema, Temporal, type AiApplyBody, type Proposals } from "@app/shared";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import type { Principal } from "../principal";
import { applyAiImport, proposalId } from "./apply";
import { withMerchants } from "./imports";

const db = getDb();
let adult: Principal = { kind: "anonymous" };
let memberId = "";
const ids = { groceries: "", shopping: "", costco: "", tesco: "" };

/**
 * A receipt's spending as the model read it: a payee and a total, no category or parts.
 *
 * @param payee - Its payee.
 * @param amount - Its total.
 * @returns The proposal.
 */
function spent(payee: string, amount: number): Proposals["spending"][number] {
  return {
    payee,
    date: Temporal.PlainDate.from("2026-11-01"),
    amount,
    categoryId: null,
    parts: [],
  };
}

beforeAll(async () => {
  await db.household.create({
    data: {
      name: "Rivera",
      timezone: "Europe/London",
      settings: { budget: true, budgetCurrency: "GBP" },
    },
  });
  memberId = (await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } })).id;
  adult = { kind: "user", userId: "user-sam", memberId, role: "adult" };
  const category = async (name: string) =>
    (await db.budgetCategory.create({ data: { kind: "expense", name } })).id;
  ids.groceries = await category("Groceries");
  ids.shopping = await category("Shopping");
  ids.costco = (
    await db.budgetMerchant.create({
      data: {
        name: "Costco",
        nameKey: "costco",
        aliases: {
          create: { kind: "exact", pattern: "costco whse bristol", addedByMemberId: memberId },
        },
        parts: {
          create: [
            { categoryId: ids.groceries, share: 8000 },
            { categoryId: ids.shopping, share: 2000 },
          ],
        },
      },
    })
  ).id;
  ids.tesco = (
    await db.budgetMerchant.create({
      data: {
        name: "Tesco",
        nameKey: "tesco",
        aliases: { create: { kind: "contains", pattern: "tesco", addedByMemberId: memberId } },
        parts: { create: { categoryId: ids.groceries, share: 10_000 } },
      },
    })
  ).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("a receipt's merchant", () => {
  // #1829: a receipt matches as a statement's lines do, and its merchant's proportions start its parts.
  it("BUD-9: is matched as the receipt is read, its proportions starting the parts it didn't give", async () => {
    const matched = await withMerchants(db, memberId, {
      events: [],
      listItems: [],
      meals: [],
      spending: [
        spent("COSTCO WHSE #0456 BRISTOL", 20_000),
        spent("TESCO STORES 2041", 500),
        spent("SUNRISE DINER", 1_200),
      ],
    });
    const [costco, tesco, unknown] = matched.spending;
    expect(costco).toMatchObject({
      merchantId: ids.costco,
      categoryId: ids.groceries,
      parts: [
        { categoryId: ids.groceries, amount: 16_000 },
        { categoryId: ids.shopping, amount: 4_000 },
      ],
    });
    expect(tesco).toMatchObject({ merchantId: ids.tesco, categoryId: ids.groceries, parts: [] });
    expect(unknown?.merchantId).toBeUndefined();
    // The inbox's imports, which no adult started, are left as they are.
    expect(await withMerchants(db, null, matched)).toBe(matched);
  });

  it("BUD-9: is matched as the receipt is applied when its review named none", async () => {
    const env = { APP_DATA_DIR: await mkdtemp(path.join(tmpdir(), "lantern-receipt-merchant-")) };
    const proposals: Proposals = {
      events: [],
      listItems: [],
      meals: [],
      spending: [{ ...spent("TESCO EXPRESS", 650), categoryId: ids.groceries }],
    };
    const row = await db.aiImport.create({
      data: {
        inputType: "pdf",
        input: "",
        status: "ready",
        startedByMemberId: memberId,
        proposals: proposalsSchema.encode(proposals),
      },
    });
    const body: AiApplyBody = {
      events: [],
      listItems: [],
      meals: [],
      spending: [
        {
          index: 0,
          payee: "TESCO EXPRESS",
          date: Temporal.PlainDate.from("2026-11-01"),
          amount: 650,
          categoryId: ids.groceries,
        },
      ],
    };
    await applyAiImport(db, adult, row.id, body, env);
    const entry = await db.budgetEntry.findUniqueOrThrow({
      where: { id: proposalId(row.id, "spending", 0) },
    });
    expect(entry).toMatchObject({ merchantId: ids.tesco, payee: "TESCO EXPRESS" });
  });
});
