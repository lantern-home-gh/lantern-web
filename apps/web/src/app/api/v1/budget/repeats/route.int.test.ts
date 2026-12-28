// route.int.test.ts: monthly repeats: made, listed, changed, and stopped through the API, and each month's copy added
// once by the worker's run, on a short month's last day, never again once deleted, even after the purge.

// Covers GET and POST /api/v1/budget/repeats, PATCH and DELETE /api/v1/budget/repeats/:id, and addDueRepeats.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { addDueRepeats, getDb } from "@app/core";
import { budgetRepeatSchema, budgetRepeatsResponseSchema, Temporal } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { DELETE, PATCH } from "./[id]/route";
import { call, seedHousehold, type Seed } from "../../members/test-support";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const db = getDb();
let seed: Seed;
let rent: string;
let salary: string;

const RENT = "0190f3a0-0000-7000-8000-000000000b01";
const SHARED = "0190f3a0-0000-7000-8000-000000000b02";

/**
 * Runs the worker's job at noon UTC on a day.
 *
 * @param day - The day, as `2031-02-28`.
 * @returns How many copies it added.
 */
const runOn = (day: string) => addDueRepeats(db, Temporal.Instant.from(`${day}T12:00:00Z`));

/**
 * A repeat's copies, oldest first.
 *
 * @param repeatId - The repeat.
 * @returns Their days, totals, sources, and shares.
 */
const copiesOf = (repeatId: string) =>
  db.budgetEntry.findMany({
    where: { repeatId, deletedAt: null },
    orderBy: { date: "asc" },
    include: { shares: true },
  });

/**
 * Makes a repeat as the admin.
 *
 * @param body - The repeat.
 * @returns The response.
 */
const create = (body: object) =>
  call(POST, "POST", "/api/v1/budget/repeats", { principal: seed.admin, body });

beforeAll(async () => {
  seed = await seedHousehold();
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  rent = (await db.budgetCategory.create({ data: { kind: "expense", name: "Rent" } })).id;
  salary = (await db.budgetCategory.create({ data: { kind: "income", name: "Salary" } })).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budget/repeats", () => {
  it("BUD-3: makes a repeat once over a replay and lists it", async () => {
    const body = {
      id: RENT,
      dayOfMonth: 31,
      entry: { amount: 120_000, payee: "Landlord", categoryId: rent },
      startMonth: "2031-02",
    };
    const first = await create(body);
    expect(first.status).toBe(201);
    expect(budgetRepeatSchema.parse(await first.json())).toMatchObject({
      dayOfMonth: 31,
      entry: { amount: 120_000, payee: "Landlord", note: null },
      nextMonth: Temporal.PlainYearMonth.from("2031-02"),
    });
    expect((await create(body)).status).toBe(200);
    const listed = await call(GET, "GET", "/api/v1/budget/repeats", { principal: seed.admin });
    expect(budgetRepeatsResponseSchema.parse(await listed.json()).repeats).toHaveLength(1);
  });

  it("BUD-3: adds each month's copy once its day comes, the 31st on February's last day, and never twice", async () => {
    expect(await runOn("2031-02-27")).toBe(0);
    expect(await runOn("2031-02-28")).toBe(1);
    expect(await runOn("2031-02-28")).toBe(0);
    // A run missed through March adds March's copy on the next, and April's day hasn't come.
    expect(await runOn("2031-04-02")).toBe(1);
    const copies = await copiesOf(RENT);
    expect(copies.map((copy) => copy.date.toISOString().slice(0, 10))).toEqual([
      "2031-02-28",
      "2031-03-31",
    ]);
    expect(copies[0]).toMatchObject({ source: "repeat", amount: 120_000n, payee: "Landlord" });
    expect(copies[0]?.shares).toMatchObject([{ memberId: seed.ids.admin, amount: 120_000n }]);
  });

  it("BUD-3: a copy deleted and then purged is never added again", async () => {
    const [february] = await copiesOf(RENT);
    if (february === undefined) throw new Error("No February copy");
    await db.budgetShare.deleteMany({ where: { entryId: february.id } });
    await db.budgetEntry.delete({ where: { id: february.id } });
    expect(await runOn("2031-04-02")).toBe(0);
    expect(await copiesOf(RENT)).toHaveLength(1);
  });

  it("BUD-3: a change reaches the copies still to come, and a stop ends them", async () => {
    const patched = await call(PATCH, "PATCH", `/api/v1/budget/repeats/${RENT}`, {
      principal: seed.admin,
      params: { id: RENT },
      body: { entry: { amount: 125_000, payee: "Landlord", categoryId: rent } },
    });
    expect(patched.status).toBe(200);
    expect(await runOn("2031-04-30")).toBe(1);
    expect((await copiesOf(RENT)).map((copy) => copy.amount)).toEqual([120_000n, 125_000n]);

    const stop = (principal = seed.admin) =>
      call(DELETE, "DELETE", `/api/v1/budget/repeats/${RENT}`, { principal, params: { id: RENT } });
    // Someone else's repeat doesn't exist for them.
    expect((await stop(seed.adult)).status).toBe(404);
    expect((await stop()).status).toBe(204);
    expect((await stop()).status).toBe(204);
    expect(await runOn("2031-05-31")).toBe(0);
    const listed = await call(GET, "GET", "/api/v1/budget/repeats", { principal: seed.admin });
    expect(budgetRepeatsResponseSchema.parse(await listed.json()).repeats).toEqual([]);
  });

  it("BUD-4: a split repeat splits each copy, and falls back to the payer once the other adult leaves", async () => {
    const split = [
      { memberId: seed.ids.admin, amount: 3_000 },
      { memberId: seed.ids.adult, amount: 3_000 },
    ];
    expect(
      (
        await create({
          id: SHARED,
          dayOfMonth: 1,
          entry: { amount: 6_000, payee: "Internet", categoryId: rent, split },
          startMonth: "2031-06",
        })
      ).status,
    ).toBe(201);
    expect(await runOn("2031-06-01")).toBe(1);
    expect((await copiesOf(SHARED))[0]?.shares).toHaveLength(2);
    await db.member.update({ where: { id: seed.ids.adult }, data: { active: false } });
    expect(await runOn("2031-07-01")).toBe(1);
    expect((await copiesOf(SHARED))[1]?.shares).toMatchObject([
      { memberId: seed.ids.admin, amount: 6_000n },
    ]);
    await db.member.update({ where: { id: seed.ids.adult }, data: { active: true } });
  });

  it("BUD-3: checks a repeat as a transaction, and refuses children, the contributor, and displays", async () => {
    const income = await create({
      dayOfMonth: 25,
      entry: {
        amount: 300_000,
        categoryId: salary,
        split: [
          { memberId: seed.ids.admin, amount: 150_000 },
          { memberId: seed.ids.adult, amount: 150_000 },
        ],
      },
      startMonth: "2031-06",
    });
    expect(await income.json()).toMatchObject({ code: "income_not_split" });
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/budget/repeats", { principal })).status).toBe(403);
    }
  });

  it("BUD-1: adds nothing while the budget is off, and answers 409", async () => {
    await db.household.updateMany({ data: { settings: { budget: false, budgetCurrency: "GBP" } } });
    expect(await runOn("2031-08-01")).toBe(0);
    expect(
      (await call(GET, "GET", "/api/v1/budget/repeats", { principal: seed.admin })).status,
    ).toBe(409);
    await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
    // Turned on again, the month missed is added.
    expect(await runOn("2031-08-01")).toBe(1);
  });
});
