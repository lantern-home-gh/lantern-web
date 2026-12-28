// route.int.test.ts: incomes tied to the expenses they pay back: many to many but never a chain, the payer's alone,
// checked, untied one pair or all and by a delete, a change of kind, and an undo, read in tie order, audited, exported.

// BUD-10 (#1891, #1991; docs/decisions/1890-paid-back.md, 1990-paid-back-several.md).

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { exportEverything, getDb, type Principal } from "@app/core";
import { budgetEntriesResponseSchema, type NewBudgetEntryBody } from "@app/shared";
import { unzipSync } from "fflate";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../../budgets/[id]/entries/route";
import { call, seedHousehold, type Seed } from "../../members/test-support";
import { DELETE as REMOVE, PATCH } from "../entries/[id]/route";
import { POST } from "../entries/route";
import { DELETE as UNTIE } from "./[id]/route";
import { PUT } from "./route";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const db = getDb();
let seed: Seed;
let jo: string;
let sam: string;
let budgets: Record<string, string>;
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
 * Adds a transaction for Jo unless told otherwise.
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
 * Ties an income to an expense.
 *
 * @param incomeId - The income.
 * @param expenseId - The expense.
 * @param principal - Who ties them; Jo unless given.
 * @returns The response.
 */
const tie = (incomeId: string, expenseId: string, principal: Principal = seed.admin) =>
  call(PUT, "PUT", "/api/v1/budget/ties", { principal, body: { incomeId, expenseId } });

/**
 * Unties a transaction.
 *
 * @param id - Either side.
 * @param other - The other side of the one tie to untie; every tie without it.
 * @param principal - Who unties it.
 * @returns The response.
 */
const untie = (id: string, other?: string, principal: Principal = seed.admin) =>
  call(UNTIE, "DELETE", `/api/v1/budget/ties/${id}${other === undefined ? "" : `?with=${other}`}`, {
    principal,
    params: { id },
  });

/**
 * How many ties a transaction has, either side.
 *
 * @param id - The transaction.
 * @returns The count.
 */
const tiesOf = (id: string) =>
  db.budgetTie.count({ where: { OR: [{ incomeId: id }, { expenseId: id }] } });

/**
 * Adds an expense of Jo's own, not split.
 *
 * @param amount - Its total, in minor units.
 * @param payee - Its payee.
 * @returns Its id.
 */
const expense = (amount: number, payee: string) =>
  add({ date: "2031-11-10", amount, payee, categoryId: dining });

/**
 * Adds an income of Jo's.
 *
 * @param amount - Its total, in minor units.
 * @param payee - Its payee.
 * @returns Its id.
 */
const income = (amount: number, payee: string) =>
  add({ date: "2031-11-12", amount, payee, categoryId: side });

/**
 * A member's own November, as their budget lists it.
 *
 * @param principal - Whose budget, read by them.
 * @returns The transactions by id.
 */
async function novemberOf(principal: Principal) {
  const memberId = principal.kind === "user" ? (principal.memberId ?? "") : "";
  const id = budgets[memberId] ?? "";
  const response = await call(GET, "GET", `/api/v1/budgets/${id}/entries?month=2031-11`, {
    principal,
    params: { id },
  });
  const { entries } = budgetEntriesResponseSchema.parse(await response.json());
  return new Map(entries.map((entry) => [entry.id, entry]));
}

/**
 * A 300 dinner Jo paid, split with Sam 150 each, and Kelly's 217 paying Jo back.
 *
 * @returns The two transactions' ids.
 */
async function dinnerAndPayback() {
  const dinner = await add({
    date: "2031-11-15",
    amount: 30_000,
    payee: "Tres Amigos",
    categoryId: dining,
    split: [
      { memberId: jo, amount: 15_000 },
      { memberId: sam, amount: 15_000 },
    ],
  });
  const payback = await add({
    date: "2031-11-16",
    amount: 21_700,
    payee: "Kelly Parker",
    categoryId: side,
  });
  return { dinner, payback };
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
  [dining, side] = (
    await Promise.all([
      db.budgetCategory.create({ data: { kind: "expense", name: "Dining out" } }),
      db.budgetCategory.create({ data: { kind: "income", name: "Side income" } }),
    ])
  ).map((row) => row.id) as [string, string];
});

beforeEach(async () => {
  await db.budgetTie.deleteMany();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budget/ties", () => {
  it("BUD-10: ties an income to its expense, the tied amount the smaller of the income and Jo's own share", async () => {
    const { dinner, payback } = await dinnerAndPayback();
    expect((await tie(payback, dinner)).status).toBe(204);
    // A replay changes nothing.
    expect((await tie(payback, dinner)).status).toBe(204);
    const joNovember = await novemberOf(seed.admin);
    // Jo's own share is 150, less than the 217 that came back, so the tie takes 150.
    expect(joNovember.get(payback)?.paysBack).toMatchObject({
      entryId: dinner,
      payee: "Tres Amigos",
      amount: 15_000,
    });
    expect(joNovember.get(dinner)?.paidBackBy).toMatchObject({
      entryId: payback,
      payee: "Kelly Parker",
      amount: 15_000,
    });
    expect(joNovember.get(dinner)?.paidBackByTies).toEqual([
      expect.objectContaining({ entryId: payback, amount: 15_000, otherTies: 0 }),
    ]);
    // Sam's share of the dinner says nothing of Jo's income.
    expect((await novemberOf(seed.adult)).get(dinner)?.paidBackBy).toBeNull();
    const audit = await db.auditLog.findFirstOrThrow({
      where: { action: "budget.tie" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit.diff).toEqual({ incomeId: payback, expenseId: dinner });
  });

  it("BUD-10: unties from either side, untying again changing nothing", async () => {
    const { dinner, payback } = await dinnerAndPayback();
    await tie(payback, dinner);
    expect((await untie(dinner)).status).toBe(204);
    expect((await novemberOf(seed.admin)).get(payback)?.paysBack).toBeNull();
    expect((await untie(dinner)).status).toBe(204);
    await tie(payback, dinner);
    expect((await untie(payback)).status).toBe(204);
    expect((await novemberOf(seed.admin)).get(dinner)?.paidBackBy).toBeNull();
    expect(await db.auditLog.count({ where: { action: "budget.untie" } })).toBe(2);
  });

  it("BUD-10: ties one income to several expenses, taking from it in the order they were tied", async () => {
    const transfer = await income(10_000, "Kelly Parker");
    const dinner = await expense(6000, "Tres Amigos");
    const cinema = await expense(7000, "Cinema");
    expect((await tie(transfer, dinner)).status).toBe(204);
    expect((await tie(transfer, cinema)).status).toBe(204);
    const november = await novemberOf(seed.admin);
    // 100 back: the dinner, tied first, takes its 60, and the cinema the 40 left.
    expect(november.get(transfer)?.paysBackTies).toEqual([
      expect.objectContaining({ entryId: dinner, amount: 6000, otherTies: 0 }),
      expect.objectContaining({ entryId: cinema, amount: 4000, otherTies: 0 }),
    ]);
    expect(november.get(transfer)?.paysBack).toMatchObject({ entryId: dinner, amount: 6000 });
    expect(november.get(cinema)?.paidBackByTies).toEqual([
      expect.objectContaining({ entryId: transfer, amount: 4000, otherTies: 1 }),
    ]);
  });

  it("BUD-10: ties several incomes to one expense, each taking what's left", async () => {
    const dinner = await expense(9000, "Tres Amigos");
    const kelly = await income(5000, "Kelly Parker");
    const pat = await income(5000, "Pat");
    await tie(kelly, dinner);
    await tie(pat, dinner);
    expect((await novemberOf(seed.admin)).get(dinner)?.paidBackByTies).toEqual([
      expect.objectContaining({ entryId: kelly, amount: 5000, otherTies: 0 }),
      expect.objectContaining({ entryId: pat, amount: 4000, otherTies: 0 }),
    ]);
  });

  it("BUD-10: unties one pair with `with`, leaving the others", async () => {
    const transfer = await income(10_000, "Kelly Parker");
    const dinner = await expense(6000, "Tres Amigos");
    const cinema = await expense(7000, "Cinema");
    await tie(transfer, dinner);
    await tie(transfer, cinema);
    expect((await untie(cinema, transfer)).status).toBe(204);
    expect(await tiesOf(transfer)).toBe(1);
    expect(await tiesOf(cinema)).toBe(0);
    // Without `with`, every tie goes, as apps from before many-to-many ask.
    await tie(transfer, cinema);
    expect((await untie(transfer)).status).toBe(204);
    expect(await tiesOf(transfer)).toBe(0);
  });

  it("BUD-10: refuses a chain: both sides already tied, or one of several another has", async () => {
    const transfer = await income(10_000, "Kelly Parker");
    const dinner = await expense(6000, "Tres Amigos");
    const cinema = await expense(7000, "Cinema");
    await tie(transfer, dinner);
    await tie(transfer, cinema);
    const pat = await income(2000, "Pat");
    const lunch = await expense(3000, "Cafe");
    const sky = await income(1000, "Sky");
    await tie(sky, lunch);
    for (const [incomeId, expenseId] of [
      // The cinema is one of several the transfer pays back.
      [pat, cinema],
      // The transfer and the lunch both have ties already.
      [transfer, lunch],
    ] as const) {
      const response = await tie(incomeId, expenseId);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: "already_tied" });
    }
  });

  it("BUD-10: ties only an income to an expense with totals above zero", async () => {
    const another = await add({ date: "2031-11-20", amount: 5000, payee: "Pat", categoryId: side });
    const lunch = await add({
      date: "2031-11-21",
      amount: 4000,
      payee: "Cafe",
      categoryId: dining,
    });
    const kinds = await tie(lunch, another);
    expect(kinds.status).toBe(422);
    expect(await kinds.json()).toMatchObject({ code: "tie_kinds" });
    const refund = await add({
      date: "2031-11-22",
      amount: -1000,
      payee: "Cafe refund",
      categoryId: dining,
    });
    const amount = await tie(another, refund);
    expect(amount.status).toBe(422);
    expect(await amount.json()).toMatchObject({ code: "tie_amount" });
  });

  it("BUD-10: lets only the adult who paid both tie them: not the one with a share, a child, or a display", async () => {
    const { dinner, payback } = await dinnerAndPayback();
    const sams = await add(
      { date: "2031-11-18", amount: 2000, payee: "Sam's bonus", categoryId: side },
      seed.adult,
    );
    // Sam has a share of Jo's dinner, but didn't pay it.
    const shared = await tie(sams, dinner, seed.adult);
    expect(shared.status).toBe(403);
    expect(await shared.json()).toMatchObject({ code: "payer_only" });
    // Jo's income isn't in Sam's budget at all, beside an expense of Sam's own. (The rows are locked in id order, so a
    // pair holding the dinner Sam has a share of may answer that first.)
    const samsLunch = await add(
      { date: "2031-11-19", amount: 1200, payee: "Sam's lunch", categoryId: dining },
      seed.adult,
    );
    expect((await tie(payback, samsLunch, seed.adult)).status).toBe(404);
    for (const principal of [seed.child, seed.display]) {
      expect((await tie(payback, dinner, principal)).status).toBe(403);
    }
    await tie(payback, dinner);
    expect((await untie(dinner, undefined, seed.adult)).status).toBe(403);
  });

  it("BUD-10: unties when either side is deleted, or its category changes to the other kind", async () => {
    const first = await dinnerAndPayback();
    await tie(first.payback, first.dinner);
    await call(REMOVE, "DELETE", `/api/v1/budget/entries/${first.dinner}`, {
      principal: seed.admin,
      params: { id: first.dinner },
    });
    expect(await tiesOf(first.payback)).toBe(0);

    const second = await dinnerAndPayback();
    await tie(second.payback, second.dinner);
    await call(PATCH, "PATCH", `/api/v1/budget/entries/${second.payback}`, {
      principal: seed.admin,
      params: { id: second.payback },
      body: { categoryId: dining },
    });
    expect(await tiesOf(second.payback)).toBe(0);
  });

  it("BUD-10: unties when an import's undo removes the expense outright", async () => {
    const { dinner, payback } = await dinnerAndPayback();
    await tie(payback, dinner);
    // An import's undo, and the purge, delete outright: the tie goes with it.
    await db.budgetEntry.delete({ where: { id: dinner } });
    expect(await tiesOf(payback)).toBe(0);
  });

  it("BUD-10: keeps the tie in the export", async () => {
    const { dinner, payback } = await dinnerAndPayback();
    await tie(payback, dinner);
    const { stream } = await exportEverything(db, seed.admin);
    const files = unzipSync(new Uint8Array(await new Response(stream).arrayBuffer()));
    const data = JSON.parse(new TextDecoder().decode(files["data.json"])) as {
      budgetTies: { incomeId: string; expenseId: string }[];
    };
    expect(data.budgetTies).toEqual([
      expect.objectContaining({ incomeId: payback, expenseId: dinner }),
    ]);
  });
});
