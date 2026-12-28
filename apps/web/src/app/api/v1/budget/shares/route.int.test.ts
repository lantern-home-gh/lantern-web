// route.int.test.ts: splits: a cost split between adults lands in each budget at once, and the adult it's split with
// refiles their share or sends it back, while only the payer changes the split.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import {
  budgetEntriesResponseSchema,
  budgetEntrySchema,
  type NewBudgetEntryBody,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PATCH as REFILE } from "./[id]/route";
import { POST as SEND_BACK } from "./[id]/send-back/route";
import { POST } from "../entries/route";
import { PATCH } from "../entries/[id]/route";
import { GET } from "../../budgets/[id]/entries/route";
import { call, seedHousehold, type Seed } from "../../members/test-support";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const db = getDb();
let seed: Seed;
let jo: string;
let sam: string;
let budgets: Record<string, string>;
let groceries: string;
let household: string;
let salary: string;

const DINNER = "0190f3a0-0000-7000-8000-000000000f01";

/**
 * Adds a transaction.
 *
 * @param body - The transaction.
 * @param principal - Who paid; Jo unless given.
 * @returns The response.
 */
function add(body: NewBudgetEntryBody, principal: Principal = seed.admin) {
  return call(POST, "POST", "/api/v1/budget/entries", { principal, body });
}

/**
 * A member's own March, as their budget lists it.
 *
 * @param principal - Whose budget, read by them.
 * @returns The transactions.
 */
async function marchOf(principal: Principal) {
  const memberId = principal.kind === "user" ? (principal.memberId ?? "") : "";
  const id = budgets[memberId] ?? "";
  const response = await call(GET, "GET", `/api/v1/budgets/${id}/entries?month=2031-03`, {
    principal,
    params: { id },
  });
  return budgetEntriesResponseSchema.parse(await response.json()).entries;
}

/**
 * Sam's share of the dinner.
 *
 * @returns Its id.
 */
async function samsShare() {
  const share = await db.budgetShare.findFirstOrThrow({
    where: { entryId: DINNER, memberId: sam },
  });
  return share.id;
}

beforeAll(async () => {
  seed = await seedHousehold();
  jo = seed.ids.admin;
  sam = seed.ids.adult;
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  budgets = Object.fromEntries(
    await Promise.all(
      [jo, sam].map(async (memberId) => [
        memberId,
        (await db.budget.create({ data: { memberId } })).id,
      ]),
    ),
  ) as Record<string, string>;
  [groceries, household, salary] = (
    await Promise.all([
      db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } }),
      db.budgetCategory.create({ data: { kind: "expense", name: "Household" } }),
      db.budgetCategory.create({ data: { kind: "income", name: "Salary" } }),
    ])
  ).map((row) => row.id) as [string, string, string];
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budget/shares", () => {
  it("BUD-4: splits a cost, the payer taking the odd cent, into each budget at once, once over a replay", async () => {
    const body = {
      id: DINNER,
      date: "2031-03-08",
      amount: 20_001,
      payee: "Dinner",
      categoryId: groceries,
      split: [
        { memberId: jo, amount: 10_001 },
        { memberId: sam, amount: 10_000 },
      ],
    };
    const first = await add(body);
    expect(first.status).toBe(201);
    expect(budgetEntrySchema.parse(await first.json())).toMatchObject({
      amount: 20_001,
      share: { memberId: jo, amount: 10_001 },
      split: [
        { memberId: jo, amount: 10_001 },
        { memberId: sam, amount: 10_000 },
      ],
    });
    expect((await add(body)).status).toBe(200);
    expect(await db.budgetShare.count({ where: { entryId: DINNER } })).toBe(2);

    // Sam sees the total, payee, and day, and their own share, filed as Jo filed it and marked as Jo's adding.
    const [theirs] = await marchOf(seed.adult);
    expect(theirs).toMatchObject({
      amount: 20_001,
      payee: "Dinner",
      paidByMemberId: jo,
      share: { memberId: sam, amount: 10_000, categoryId: groceries, addedByMemberId: jo },
      split: null,
    });
  });

  it("BUD-4: refuses shares that don't add up, a child's share, and income split at all", async () => {
    const shares = await add({
      date: "2031-03-09",
      amount: 20_000,
      categoryId: groceries,
      split: [
        { memberId: jo, amount: 10_000 },
        { memberId: sam, amount: 9_999 },
      ],
    });
    expect(shares.status).toBe(422);
    expect(await shares.json()).toMatchObject({ code: "shares_total" });
    const child = await add({
      date: "2031-03-09",
      amount: 200,
      categoryId: groceries,
      split: [
        { memberId: jo, amount: 100 },
        { memberId: seed.ids.child, amount: 100 },
      ],
    });
    expect(await child.json()).toMatchObject({ code: "not_an_adult" });
    const income = await add({
      date: "2031-03-09",
      amount: 200,
      categoryId: salary,
      split: [
        { memberId: jo, amount: 100 },
        { memberId: sam, amount: 100 },
      ],
    });
    expect(await income.json()).toMatchObject({ code: "income_not_split" });
  });

  it("BUD-4: lets the share's adult refile it, which survives the payer's change to the split", async () => {
    const refiled = await call(REFILE, "PATCH", `/api/v1/budget/shares/${await samsShare()}`, {
      principal: seed.adult,
      params: { id: await samsShare() },
      body: { categoryId: household },
    });
    expect(budgetEntrySchema.parse(await refiled.json()).share.categoryId).toBe(household);
    // Not to income, and not someone else's share.
    const toIncome = await call(REFILE, "PATCH", `/api/v1/budget/shares/${await samsShare()}`, {
      principal: seed.adult,
      params: { id: await samsShare() },
      body: { categoryId: salary },
    });
    expect(await toIncome.json()).toMatchObject({ code: "income_not_split" });
    const notTheirs = await call(REFILE, "PATCH", `/api/v1/budget/shares/${await samsShare()}`, {
      principal: seed.admin,
      params: { id: await samsShare() },
      body: { categoryId: household },
    });
    expect(notTheirs.status).toBe(404);

    // Only the payer changes the split; Sam is refused.
    const change = (body: object, principal: Principal) =>
      call(PATCH, "PATCH", `/api/v1/budget/entries/${DINNER}`, {
        principal,
        params: { id: DINNER },
        body,
      });
    const bySam = await change({ amount: 1 }, seed.adult);
    expect(bySam.status).toBe(403);
    expect(await bySam.json()).toMatchObject({ code: "payer_only" });
    // A new total keeps Sam's share and gives Jo the rest; Sam's category stays theirs.
    const total = await change({ amount: 30_000 }, seed.admin);
    expect(budgetEntrySchema.parse(await total.json()).split).toEqual([
      { memberId: jo, amount: 20_000 },
      { memberId: sam, amount: 10_000 },
    ]);
    const resplit = await change(
      {
        split: [
          { memberId: jo, amount: 15_000 },
          { memberId: sam, amount: 15_000 },
        ],
      },
      seed.admin,
    );
    expect(resplit.status).toBe(200);
    expect((await marchOf(seed.adult))[0]?.share).toMatchObject({
      amount: 15_000,
      categoryId: household,
    });
  });

  it("BUD-4: sends a share back onto the payer's own, and refuses the payer's own", async () => {
    const id = await samsShare();
    const own = await db.budgetShare.findFirstOrThrow({ where: { entryId: DINNER, memberId: jo } });
    const ownBack = await call(SEND_BACK, "POST", `/api/v1/budget/shares/${own.id}/send-back`, {
      principal: seed.admin,
      params: { id: own.id },
    });
    expect(await ownBack.json()).toMatchObject({ code: "own_share" });

    const back = await call(SEND_BACK, "POST", `/api/v1/budget/shares/${id}/send-back`, {
      principal: seed.adult,
      params: { id },
    });
    expect(back.status).toBe(204);
    expect(await marchOf(seed.adult)).toEqual([]);
    expect((await marchOf(seed.admin))[0]).toMatchObject({
      share: { memberId: jo, amount: 30_000 },
      split: [{ memberId: jo, amount: 30_000 }],
    });
    // Sent back once, it's gone: a second time is 404.
    const again = await call(SEND_BACK, "POST", `/api/v1/budget/shares/${id}/send-back`, {
      principal: seed.adult,
      params: { id },
    });
    expect(again.status).toBe(404);
  });
});
