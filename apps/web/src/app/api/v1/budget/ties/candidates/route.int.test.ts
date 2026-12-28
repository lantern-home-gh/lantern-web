// route.int.test.ts: what a tie's other side can be chosen from: the adult's own transactions of the other kind that
// the tie's shape allows, from any month, nearest first, narrowed by payee and limited, and nobody else's.

// BUD-10 (#1900, #1991; docs/decisions/1990-paid-back-several.md).

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { budgetTieCandidatesResponseSchema, type NewBudgetEntryBody } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../../../members/test-support";
import { POST } from "../../entries/route";
import { PUT } from "../route";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../../../members/test-support"));

const db = getDb();
let seed: Seed;
let jo: string;
let sam: string;
let dining: string;
let side: string;
let ids = 0;

/**
 * A fresh transaction id.
 *
 * @returns It.
 */
const nextId = () => {
  ids += 1;
  return `0190f3a0-0000-7000-8000-${ids.toString(16).padStart(12, "0")}`;
};

/**
 * Adds a transaction, Jo's unless told otherwise.
 *
 * @param body - Its fields, without the id.
 * @param principal - Who pays.
 * @returns Its id.
 */
async function add(body: Omit<NewBudgetEntryBody, "id">, principal: Principal = seed.admin) {
  const id = nextId();
  const response = await call(POST, "POST", "/api/v1/budget/entries", {
    principal,
    body: { id, ...body },
  });
  expect(response.status).toBeLessThan(300);
  return id;
}

/**
 * Reads a transaction's candidates.
 *
 * @param entry - The transaction.
 * @param extra - The search and limit, as a query string's tail.
 * @param principal - Who reads; Jo unless given.
 * @returns The response.
 */
const candidates = (entry: string, extra = "", principal: Principal = seed.admin) =>
  call(GET, "GET", `/api/v1/budget/ties/candidates?entry=${entry}${extra}`, { principal });

/**
 * The payees a read gives, in order.
 *
 * @param response - The read's response.
 * @returns The payees.
 */
async function payees(response: Response) {
  expect(response.status).toBe(200);
  const body = budgetTieCandidatesResponseSchema.parse(await response.json());
  return body.candidates.map((candidate) => candidate.payee);
}

let payback: string;
let dinner: string;

beforeAll(async () => {
  seed = await seedHousehold();
  jo = seed.ids.admin;
  sam = seed.ids.adult;
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  await Promise.all([jo, sam].map((memberId) => db.budget.create({ data: { memberId } })));
  [dining, side] = (
    await Promise.all([
      db.budgetCategory.create({ data: { kind: "expense", name: "Dining out" } }),
      db.budgetCategory.create({ data: { kind: "income", name: "Side income" } }),
    ])
  ).map((row) => row.id) as [string, string];
  payback = await add({
    date: "2031-11-16",
    amount: 21_700,
    payee: "Kelly Parker",
    categoryId: side,
  });
  // Expenses across a year and more, some far from the payback's day.
  dinner = await add({
    date: "2031-11-15",
    amount: 30_000,
    payee: "Tres Amigos",
    categoryId: dining,
    split: [
      { memberId: jo, amount: 18_000 },
      { memberId: sam, amount: 12_000 },
    ],
  });
  await add({ date: "2031-11-20", amount: 1850, payee: "Taxi", categoryId: dining });
  await add({ date: "2031-03-02", amount: 4000, payee: "Pizza Express", categoryId: dining });
  await add({ date: "2032-06-30", amount: 2600, payee: "Tres Amigos", categoryId: dining });
  await add({ date: "2029-12-24", amount: 9900, payee: "Café Rouge", categoryId: dining });
  // Left out: another income, a refund, Sam's, and one already tied.
  await add({ date: "2031-11-16", amount: 5000, payee: "Bonus", categoryId: side });
  await add({ date: "2031-11-16", amount: -1000, payee: "Refund", categoryId: dining });
  await add(
    { date: "2031-11-16", amount: 4000, payee: "Sam's dinner", categoryId: dining },
    seed.adult,
  );
  const tied = await add({ date: "2031-11-17", amount: 3000, payee: "Tied", categoryId: dining });
  const other = await add({ date: "2031-11-17", amount: 3000, payee: "Pat", categoryId: side });
  expect(
    (
      await call(PUT, "PUT", "/api/v1/budget/ties", {
        principal: seed.admin,
        body: { incomeId: other, expenseId: tied },
      })
    ).status,
  ).toBe(204);
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budget/ties/candidates", () => {
  it("BUD-10: lists Jo's expenses from any month, nearest the payback's day first, less one paid back in full", async () => {
    expect(await payees(await candidates(payback))).toEqual([
      "Tres Amigos",
      "Taxi",
      // 227 days after, then 259 before, then nearly two years before.
      "Tres Amigos",
      "Pizza Express",
      "Café Rouge",
    ]);
  });

  it("BUD-10: keeps the nearest when limited, whichever side of the day they're on", async () => {
    expect(await payees(await candidates(payback, "&limit=3"))).toEqual([
      "Tres Amigos",
      "Taxi",
      "Tres Amigos",
    ]);
  });

  it("BUD-10: narrows them by payee, ignoring case, in every month", async () => {
    expect(await payees(await candidates(payback, "&q=tres"))).toEqual([
      "Tres Amigos",
      "Tres Amigos",
    ]);
    expect(await payees(await candidates(payback, "&q=ROUGE"))).toEqual(["Café Rouge"]);
  });

  it("BUD-10: lists incomes for an expense, with what each brings to a tie", async () => {
    const response = await candidates(dinner);
    expect(response.status).toBe(200);
    const body = budgetTieCandidatesResponseSchema.parse(await response.json());
    expect(body.candidates.map((candidate) => candidate.payee)).toEqual(["Kelly Parker", "Bonus"]);
    expect(body.candidates[0]).toMatchObject({ amount: 21_700, tieAmount: 21_700 });
    // For an income, an expense brings Jo's own share, not its total.
    const forIncome = budgetTieCandidatesResponseSchema.parse(
      await (await candidates(payback, "&q=amigos&limit=1")).json(),
    );
    expect(forIncome.candidates[0]).toMatchObject({ amount: 30_000, tieAmount: 18_000 });
  });

  it("BUD-10: offers what has something left, but only untied ones to a tied transaction, and none to one of several", async () => {
    const tieThem = async (incomeId: string, expenseId: string) => {
      const response = await call(PUT, "PUT", "/api/v1/budget/ties", {
        principal: seed.admin,
        body: { incomeId, expenseId },
      });
      expect(response.status).toBe(204);
    };
    const gift = await add({
      date: "2031-11-15",
      amount: 5000,
      payee: "Zed gift",
      categoryId: side,
    });
    const books = await add({
      date: "2031-11-15",
      amount: 2000,
      payee: "Zed books",
      categoryId: dining,
    });
    const games = await add({
      date: "2031-11-15",
      amount: 1000,
      payee: "Zed games",
      categoryId: dining,
    });
    await tieThem(gift, books);
    // The gift has 30 of its 50 left, so the games may take it too.
    const forGames = budgetTieCandidatesResponseSchema.parse(
      await (await candidates(games, "&q=zed")).json(),
    );
    expect(forGames.candidates).toEqual([
      expect.objectContaining({ payee: "Zed gift", tieAmount: 3000, ties: 1 }),
    ]);
    // Tied, the gift takes only untied expenses: the games, not the books.
    expect(await payees(await candidates(gift, "&q=zed"))).toEqual(["Zed games"]);
    await tieThem(gift, games);
    await add({ date: "2031-11-15", amount: 500, payee: "Zed refund", categoryId: side });
    // The books are one of several the gift pays back, so they take no more.
    expect(await payees(await candidates(books, "&q=zed"))).toEqual([]);
  });

  it("BUD-10: is the payer's alone, and no child's or display's", async () => {
    expect((await candidates(payback, "", seed.adult)).status).toBe(404);
    expect((await candidates(payback, "", seed.child)).status).toBe(403);
    expect((await candidates(payback, "", seed.display)).status).toBe(403);
  });
});
