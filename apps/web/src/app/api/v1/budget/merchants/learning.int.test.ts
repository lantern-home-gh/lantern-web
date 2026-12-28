// learning.int.test.ts: payees matched to merchants and remembered: the import check's matches, suggestions, and new
// names, and a confirmed payee kept as a learned alias, once, matching for everyone but listed to its teacher alone.

// Covers POST /api/v1/budget/imports/check and /budget/imports with `learnAlias`, POST /budget/entries with it, and GET
// /budget/merchants.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import {
  budgetImportCheckResponseSchema,
  budgetMerchantsResponseSchema,
  newUuidv7,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as MERCHANTS } from "./route";
import { POST as CHECK } from "../imports/check/route";
import { POST as IMPORT } from "../imports/route";
import { POST as ENTRY } from "../entries/route";
import { call, seedHousehold, type Seed } from "../../members/test-support";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const db = getDb();
let seed: Seed;
let groceries: string;
let costco: string;
let sunrise: string;

const MAPPING = {
  headerRow: 0,
  date: 0,
  dateFormat: "DD/MM/YYYY",
  payee: 1,
  note: null,
  amount: { kind: "signed", column: 2, spending: "negative" },
  decimal: ".",
} as const;

/**
 * A statement line for the check or an import.
 *
 * @param payee - Its payee.
 * @param day - Its day of March.
 * @returns The line.
 */
function line(payee: string, day = 2) {
  return {
    date: `2031-03-${String(day).padStart(2, "0")}`,
    amount: -4_000,
    payee,
    note: null,
    occurrence: 0,
  };
}

/**
 * Checks lines as someone.
 *
 * @param principal - Who imports.
 * @param payees - The lines' payees.
 * @returns Each line's answer.
 */
async function check(principal: Principal, payees: readonly string[]) {
  const response = await call(CHECK, "POST", "/api/v1/budget/imports/check", {
    principal,
    body: { accountId: null, lines: payees.map((payee) => line(payee)) },
  });
  return budgetImportCheckResponseSchema.parse(await response.json()).lines;
}

/**
 * Imports lines as someone, each with a merchant and whether to learn it.
 *
 * @param principal - Who imports.
 * @param account - The account's name.
 * @param lines - Each line's payee, day, merchant, and learning.
 * @returns The response.
 */
function importLines(
  principal: Principal,
  account: string,
  lines: readonly { payee: string; day: number; merchantId: string; learnAlias: boolean }[],
) {
  return call(IMPORT, "POST", "/api/v1/budget/imports", {
    principal,
    body: {
      account: { name: account },
      mapping: MAPPING,
      fileName: `${account}.csv`,
      lines: lines.map((each) => ({
        ...line(each.payee, each.day),
        categoryId: groceries,
        merchantId: each.merchantId,
        learnAlias: each.learnAlias,
      })),
    },
  });
}

/**
 * The exact aliases one adult sees on a merchant.
 *
 * @param principal - Who reads.
 * @param id - The merchant.
 * @returns The aliases' texts.
 */
async function aliasesSeen(principal: Principal, id: string) {
  const response = await call(MERCHANTS, "GET", "/api/v1/budget/merchants", { principal });
  const merchant = budgetMerchantsResponseSchema
    .parse(await response.json())
    .merchants.find((each) => each.id === id);
  return merchant?.aliases.filter((alias) => alias.kind === "exact").map((alias) => alias.pattern);
}

beforeAll(async () => {
  seed = await seedHousehold();
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  groceries = (await db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } })).id;
  const merchant = async (name: string, exact: string | null) =>
    (
      await db.budgetMerchant.create({
        data: {
          name,
          nameKey: name.toLowerCase(),
          parts: { create: { categoryId: groceries, share: 10_000 } },
          ...(exact === null
            ? {}
            : {
                aliases: {
                  create: { kind: "exact", pattern: exact, addedByMemberId: seed.ids.admin },
                },
              }),
        },
      })
    ).id;
  costco = await merchant("Costco", "costco whse bristol");
  sunrise = await merchant("Sunrise", null);
});

afterAll(async () => {
  await db.$disconnect();
});

describe("matching and learning payees", () => {
  it("BUD-9: answers an alias's merchant, a resemblance as a suggestion, and a new merchant's name", async () => {
    const [byAlias, suggested, fresh] = await check(seed.adult, [
      "COSTCO WHSE #0456 BRISTOL",
      "SUNRISE DINER, AUSTIN TX",
      "MYSTERY SHOP 22",
    ]);
    expect(byAlias?.merchant).toMatchObject({ id: costco, how: "alias", categoryId: groceries });
    expect(byAlias?.rule).toMatchObject({ id: costco });
    expect(suggested?.merchant).toMatchObject({ id: sunrise, how: "suggested" });
    // A suggestion files nothing for the bundles that can't confirm it.
    expect(suggested?.rule).toBeNull();
    expect(fresh).toMatchObject({ merchant: null, newName: "Mystery Shop" });
  });

  it("BUD-9: keeps a confirmed payee as a learned alias once, never one under three letters", async () => {
    const made = await importLines(seed.adult, "Current", [
      { payee: "SUNRISE DINER, AUSTIN TX", day: 3, merchantId: sunrise, learnAlias: true },
      { payee: "Sunrise Diner Austin TX 0042", day: 4, merchantId: sunrise, learnAlias: true },
      { payee: "BP 1234", day: 5, merchantId: sunrise, learnAlias: true },
      { payee: "SUNRISE CAFE", day: 6, merchantId: sunrise, learnAlias: false },
    ]);
    expect(made.status).toBe(201);
    const learned = await db.budgetMerchantAlias.findMany({
      where: { merchantId: sunrise, learned: true },
    });
    expect(learned.map((alias) => [alias.pattern, alias.addedByMemberId])).toEqual([
      ["sunrise diner austin", seed.ids.adult],
    ]);
    // From then on it files without asking, the admin's lines too.
    const [after] = await check(seed.admin, ["SUNRISE DINER, AUSTIN TX"]);
    expect(after?.merchant).toMatchObject({ id: sunrise, how: "alias" });
  });

  it("BUD-9: lists a learned alias only to the adult who taught it", async () => {
    expect(await aliasesSeen(seed.adult, sunrise)).toEqual(["sunrise diner austin"]);
    expect(await aliasesSeen(seed.admin, sunrise)).toEqual([]);
  });

  it("BUD-9: learns from a transaction written with its merchant confirmed", async () => {
    const response = await call(ENTRY, "POST", "/api/v1/budget/entries", {
      principal: seed.admin,
      body: {
        id: newUuidv7(),
        date: "2031-03-08",
        amount: 2_500,
        payee: "COSTCO BATH 0099",
        categoryId: groceries,
        merchantId: costco,
        learnAlias: true,
      },
    });
    expect(response.status).toBe(201);
    expect(await aliasesSeen(seed.admin, costco)).toEqual(["costco whse bristol", "costco bath"]);
    // The same text again changes nothing.
    await call(ENTRY, "POST", "/api/v1/budget/entries", {
      principal: seed.admin,
      body: {
        id: newUuidv7(),
        date: "2031-03-09",
        amount: 1_500,
        payee: "COSTCO  BATH",
        categoryId: groceries,
        merchantId: costco,
        learnAlias: true,
      },
    });
    expect(
      await db.budgetMerchantAlias.count({ where: { merchantId: costco, pattern: "costco bath" } }),
    ).toBe(1);
  });
});
