// route.int.test.ts: balances and settling up: a split builds what one adult owes another, Settle up clears it without
// changing either budget, and only the two adults see it.

// Covers GET /api/v1/budget/balances, POST /api/v1/budget/settlements, and DELETE /api/v1/budget/settlements/:id.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { budgetMonth, getDb, type Principal } from "@app/core";
import {
  balanceByMonth,
  budgetBalancesResponseSchema,
  budgetSettlementSchema,
  Temporal,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { POST } from "../settlements/route";
import { DELETE } from "../settlements/[id]/route";
import { call, seedHousehold, type Seed } from "../../members/test-support";
import { addTestEntry } from "../../../../../../../../packages/core/src/budget/test-support";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const db = getDb();
let seed: Seed;
let ash: Principal;
let jo: string;
let sam: string;
let groceries: string;
let joBudget: string;
let samBudget: string;

const SETTLED = "0190f3a0-0000-7000-8000-000000000a01";
const MARCH = Temporal.PlainYearMonth.from("2031-03");

/**
 * A principal's balances.
 *
 * @param principal - Who reads them.
 * @returns The balances, parsed.
 */
async function balancesOf(principal: Principal) {
  const response = await call(GET, "GET", "/api/v1/budget/balances", { principal });
  expect(response.status).toBe(200);
  return budgetBalancesResponseSchema.parse(await response.json()).balances;
}

/**
 * Records a repayment.
 *
 * @param body - The repayment.
 * @param principal - Who records it.
 * @returns The response.
 */
function settle(body: object, principal: Principal) {
  return call(POST, "POST", "/api/v1/budget/settlements", { principal, body });
}

/**
 * What a budget spent on groceries in March, as its month reads.
 *
 * @param principal - The budget's owner.
 * @param budgetId - The budget.
 * @returns The actual.
 */
async function groceriesSpent(principal: Principal, budgetId: string) {
  const month = await budgetMonth(db, principal, budgetId, MARCH);
  return month.categories.find((line) => line.categoryId === groceries)?.actual;
}

beforeAll(async () => {
  seed = await seedHousehold();
  jo = seed.ids.admin;
  sam = seed.ids.adult;
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  ash = {
    kind: "user",
    userId: "user-ash",
    memberId: (await db.member.create({ data: { name: "Ash", color: "teal", role: "adult" } })).id,
    role: "adult",
  };
  joBudget = (await db.budget.create({ data: { memberId: jo } })).id;
  samBudget = (await db.budget.create({ data: { memberId: sam } })).id;
  groceries = (await db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } })).id;
  // A 200.00 bill Jo paid, split 100.00 and 100.00 with Sam.
  await addTestEntry(
    db,
    {
      date: new Date("2031-03-08"),
      amount: 20_000n,
      payee: "Market",
      paidByMemberId: jo,
    },
    [
      [
        { memberId: jo, categoryId: groceries, amount: 10_000n, addedByMemberId: jo },
        { memberId: sam, categoryId: groceries, amount: 10_000n, addedByMemberId: jo },
      ],
    ].flat(),
  );
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budget/balances", () => {
  it("BUD-5: builds what Sam owes Jo from a split, each from their own side, with the split behind it", async () => {
    expect(await balancesOf(seed.admin)).toEqual([
      {
        memberId: sam,
        amount: 10_000,
        items: [
          {
            kind: "split",
            id: expect.any(String) as string,
            date: Temporal.PlainDate.from("2031-03-08"),
            label: "Market",
            amount: 10_000,
          },
        ],
      },
    ]);
    expect((await balancesOf(seed.adult))[0]).toMatchObject({ memberId: jo, amount: -10_000 });
    // Ash isn't in it, whatever the budgets' sharing.
    expect(await balancesOf(ash)).toEqual([]);
  });

  it("BUD-5: settles up without changing either budget, once over a replay, and takes it back", async () => {
    const body = {
      id: SETTLED,
      fromMemberId: sam,
      toMemberId: jo,
      amount: 10_000,
      date: "2031-03-20",
      note: "Cash",
    };
    const first = await settle(body, seed.adult);
    expect(first.status).toBe(201);
    expect(budgetSettlementSchema.parse(await first.json())).toMatchObject({
      amount: 10_000,
      note: "Cash",
    });
    expect((await settle(body, seed.adult)).status).toBe(200);
    expect(await db.auditLog.count({ where: { action: "budget.settle" } })).toBe(1);

    expect((await balancesOf(seed.admin))[0]?.amount).toBe(0);
    expect((await balancesOf(seed.adult))[0]?.amount).toBe(0);
    // A repayment is neither spending nor income: both budgets still spent 100.00 on groceries.
    expect(await groceriesSpent(seed.admin, joBudget)).toBe(10_000);
    expect(await groceriesSpent(seed.adult, samBudget)).toBe(10_000);

    // Either of the two takes it back; anyone else is told it doesn't exist.
    const remove = (principal: Principal) =>
      call(DELETE, "DELETE", `/api/v1/budget/settlements/${SETTLED}`, {
        principal,
        params: { id: SETTLED },
      });
    expect((await remove(ash)).status).toBe(404);
    expect((await remove(seed.admin)).status).toBe(204);
    expect((await remove(seed.admin)).status).toBe(204);
    expect((await balancesOf(seed.admin))[0]?.amount).toBe(10_000);
  });

  it("BUD-5: keeps the month a repayment was for, whatever day it was paid, and none for the whole balance", async () => {
    const paid = { fromMemberId: sam, toMemberId: jo, amount: 4_000, date: "2031-04-02" };
    const march = await settle({ ...paid, month: "2031-03" }, seed.adult);
    expect(march.status).toBe(201);
    const recorded = budgetSettlementSchema.parse(await march.json());
    expect(recorded.month?.toString()).toBe("2031-03");
    // As an app from before repayments had months sends it.
    const whole = budgetSettlementSchema.parse(await (await settle(paid, seed.adult)).json());
    expect(whole.month).toBeNull();
    expect((await settle({ ...paid, month: "2031-13" }, seed.adult)).status).toBe(400);

    const [balance] = await balancesOf(seed.admin);
    const monthOf = (id: string) => balance?.items.find((item) => item.id === id)?.month;
    expect(monthOf(recorded.id)?.toString()).toBe("2031-03");
    expect(monthOf(whole.id)).toBeNull();
    // March still owes what neither repayment covered.
    expect(
      balanceByMonth(balance?.items ?? []).months.map(({ month, amount }) => [
        month.toString(),
        amount,
      ]),
    ).toEqual([["2031-03", 2_000]]);
    await db.budgetSettlement.deleteMany({ where: { id: { in: [recorded.id, whole.id] } } });
  });

  it("BUD-5: records only one's own repayments, between two adults", async () => {
    const outsider = await settle(
      { fromMemberId: sam, toMemberId: jo, amount: 100, date: "2031-03-21" },
      ash,
    );
    expect(await outsider.json()).toMatchObject({ code: "not_party" });
    const self = await settle(
      { fromMemberId: jo, toMemberId: jo, amount: 100, date: "2031-03-21" },
      seed.admin,
    );
    expect(await self.json()).toMatchObject({ code: "same_member" });
    const child = await settle(
      { fromMemberId: seed.ids.child, toMemberId: jo, amount: 100, date: "2031-03-21" },
      seed.admin,
    );
    expect(await child.json()).toMatchObject({ code: "not_an_adult" });
    expect(
      (
        await settle(
          { fromMemberId: sam, toMemberId: jo, amount: 0, date: "2031-03-21" },
          seed.adult,
        )
      ).status,
    ).toBe(400);
  });

  it("BUD-1: refuses a child, the contributor, and displays, and answers 409 while the budget is off", async () => {
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/budget/balances", { principal })).status).toBe(403);
    }
    await db.household.updateMany({ data: { settings: { budget: false, budgetCurrency: "GBP" } } });
    expect(
      (await call(GET, "GET", "/api/v1/budget/balances", { principal: seed.admin })).status,
    ).toBe(409);
    await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
  });
});
