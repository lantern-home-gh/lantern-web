// route.int.test.ts: GET /api/v1/budgets and PUT /api/v1/budgets/me/viewers, and budgetAccess behind them: who reads
// and writes which budget, swept across every kind of principal, and the last entry on one's own.

// The sweep: an admin and adults have their own; a viewer reads a budget shared with them; an adult nobody shared with,
// and an admin, get 404 for someone else's; a child, the contributor, and displays, elevated too, get 403; and every
// route answers 409 budget_off while the switch is off.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { budgetAccess, getDb, type Principal } from "@app/core";
import { budgetsResponseSchema, budgetSummarySchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { PUT } from "./me/viewers/route";
import { call, seedHousehold, type Seed } from "../members/test-support";
import { addTestEntry } from "../../../../../../../packages/core/src/budget/test-support";

vi.mock("@/server/principal", () => import("../members/test-support"));

const db = getDb();
let seed: Seed;
/** A third adult, whom nobody shares with until a test does. */
let ash: Principal;
let ashId: string;
/** A display unlocked by the admin's PIN. */
let elevated: Principal;

/**
 * The budgets a principal may open.
 *
 * @param principal - Who asks.
 * @returns The list, parsed.
 */
async function budgetsOf(principal: Principal) {
  const response = await call(GET, "GET", "/api/v1/budgets", { principal });
  expect(response.status).toBe(200);
  return budgetsResponseSchema.parse(await response.json()).budgets;
}

/**
 * Shares the principal's own budget with the members named.
 *
 * @param principal - The owner.
 * @param memberIds - The adults to share with.
 * @returns The response.
 */
function share(principal: Principal, memberIds: string[]) {
  return call(PUT, "PUT", "/api/v1/budgets/me/viewers", { principal, body: { memberIds } });
}

/**
 * Switches the household's budget on or off.
 *
 * @param on - Whether it's on.
 */
async function setBudget(on: boolean) {
  await db.household.updateMany({ data: { settings: { budget: on, budgetCurrency: "GBP" } } });
}

beforeAll(async () => {
  seed = await seedHousehold();
  const member = await db.member.create({
    data: { name: "Ash", color: "teal", role: "adult", sortOrder: 4 },
  });
  ashId = member.id;
  ash = { kind: "user", userId: "user-ash", memberId: ashId, role: "adult" };
  elevated = {
    kind: "device-elevated",
    deviceId: "0190f3a0-0000-7000-8000-0000000000d1",
    memberId: seed.ids.admin,
    role: "admin",
  };
  await setBudget(true);
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budgets", () => {
  it("BUD-1: answers 401 without credentials and 403 to a child, the contributor, and displays, elevated too", async () => {
    expect((await call(GET, "GET", "/api/v1/budgets")).status).toBe(401);
    expect(
      (await call(PUT, "PUT", "/api/v1/budgets/me/viewers", { body: { memberIds: [] } })).status,
    ).toBe(401);
    for (const principal of [seed.child, seed.contributor, seed.display, elevated]) {
      expect((await call(GET, "GET", "/api/v1/budgets", { principal })).status).toBe(403);
      expect((await share(principal, [])).status).toBe(403);
    }
  });

  it("BUD-1: answers 409 budget_off on every route while the budget is switched off", async () => {
    await setBudget(false);
    const read = await call(GET, "GET", "/api/v1/budgets", { principal: seed.admin });
    expect(read.status).toBe(409);
    expect(await read.json()).toMatchObject({ code: "budget_off" });
    expect((await share(seed.admin, [])).status).toBe(409);
    await expect(budgetAccess(db, seed.admin, ashId)).rejects.toMatchObject({ code: "budget_off" });
    await setBudget(true);
  });

  it("BUD-1: makes an adult's own budget the first time, once", async () => {
    const [first] = await budgetsOf(seed.adult);
    expect(first).toMatchObject({ memberId: seed.ids.adult, mine: true, viewerIds: [] });
    const again = await budgetsOf(seed.adult);
    expect(again).toEqual([first]);
    expect(await db.budget.count({ where: { memberId: seed.ids.adult } })).toBe(1);
  });

  it("BUD-1: shares a budget read only with chosen adults; anyone else, an admin too, is told it doesn't exist", async () => {
    const response = await share(seed.admin, [seed.ids.adult]);
    expect(response.status).toBe(200);
    const jo = budgetSummarySchema.parse(await response.json());
    expect(jo).toMatchObject({ memberId: seed.ids.admin, mine: true, viewerIds: [seed.ids.adult] });
    expect(await db.auditLog.count({ where: { action: "budget.share" } })).toBe(1);

    // Sam reads Jo's budget after their own, without its other viewers.
    expect(await budgetsOf(seed.adult)).toEqual([
      expect.objectContaining({ memberId: seed.ids.adult, mine: true }),
      { id: jo.id, memberId: seed.ids.admin, mine: false, viewerIds: [] },
    ]);
    expect(await budgetAccess(db, seed.adult, jo.id)).toMatchObject({ role: "viewer" });
    expect(await budgetAccess(db, seed.admin, jo.id)).toMatchObject({ role: "owner" });

    // Ash, whom nobody shared with, sees only their own and gets 404 for Jo's.
    expect((await budgetsOf(ash)).map((budget) => budget.memberId)).toEqual([ashId]);
    await expect(budgetAccess(db, ash, jo.id)).rejects.toMatchObject({ kind: "not_found" });
    // An admin has no special view of an adult's budget.
    const [sams] = await budgetsOf(seed.adult);
    await expect(budgetAccess(db, seed.admin, sams?.id ?? "")).rejects.toMatchObject({
      kind: "not_found",
    });
    // A child is refused before any budget is looked up.
    await expect(budgetAccess(db, seed.child, jo.id)).rejects.toMatchObject({ kind: "forbidden" });
  });

  it("BUD-1: shares only with active adults, never oneself, a child, or the contributor", async () => {
    const self = await share(seed.admin, [seed.ids.admin]);
    expect(self.status).toBe(422);
    expect(await self.json()).toMatchObject({ code: "own_budget" });
    for (const memberId of [
      seed.ids.child,
      seed.ids.contributor,
      "0190f3a0-0000-7000-8000-00000000dead",
    ]) {
      const response = await share(seed.admin, [memberId]);
      expect(response.status, memberId).toBe(422);
      expect(await response.json()).toMatchObject({ code: "not_an_adult" });
    }
  });

  it("BUD-1: a viewer made a child or deactivated loses the view at once, and gets it back", async () => {
    const jo = budgetSummarySchema.parse(
      await (await share(seed.admin, [seed.ids.adult, ashId])).json(),
    );
    expect(await budgetAccess(db, ash, jo.id)).toMatchObject({ role: "viewer" });

    await db.member.update({ where: { id: ashId }, data: { role: "child" } });
    await expect(budgetAccess(db, ash, jo.id)).rejects.toMatchObject({ kind: "not_found" });
    expect((await budgetsOf(seed.admin))[0]?.viewerIds).toEqual([seed.ids.adult]);
    await db.member.update({ where: { id: ashId }, data: { role: "adult" } });
    expect(await budgetAccess(db, ash, jo.id)).toMatchObject({ role: "viewer" });

    await db.member.update({ where: { id: ashId }, data: { active: false } });
    await expect(budgetAccess(db, ash, jo.id)).rejects.toMatchObject({ kind: "not_found" });
    await db.member.update({ where: { id: ashId }, data: { active: true } });

    // An empty list stops sharing it.
    expect((await share(seed.admin, [])).status).toBe(200);
    await expect(budgetAccess(db, seed.adult, jo.id)).rejects.toMatchObject({ kind: "not_found" });
  });
});

describe("the last entry", () => {
  // #1821: Home's This month card says when the adult last entered something, by when it was entered, not its day.
  it("DASH-3: is one's own newest entered transaction, never a repeat's copy, a deleted one, or another adult's", async () => {
    const own = (await budgetsOf(ash)).find((budget) => budget.mine);
    expect(own?.lastEntry).toBeNull();
    const category = await db.budgetCategory.create({ data: { kind: "expense", name: "Shops" } });
    const enter = (
      payer: string,
      payee: string,
      createdAt: string,
      more: { source?: "typed" | "csv" | "repeat"; deletedAt?: Date; sharedWith?: string } = {},
    ) =>
      addTestEntry(
        db,
        {
          // The bakery's day is the latest, so ordering by the day rather than when it was entered would pick it.
          date: new Date(payee === "Bakery" ? "2031-03-20" : "2031-03-01"),
          amount: 1000n,
          payee,
          paidByMemberId: payer,
          source: more.source ?? "typed",
          deletedAt: more.deletedAt ?? null,
          createdAt: new Date(createdAt),
        },
        [
          [payer, ...(more.sharedWith === undefined ? [] : [more.sharedWith])].map((memberId) => ({
            memberId,
            categoryId: category.id,
            amount: 500n,
            addedByMemberId: payer,
          })),
        ].flat(),
      );
    await enter(ashId, "Bakery", "2031-03-02T09:00:00Z");
    await enter(ashId, "Tesco", "2031-03-03T09:00:00Z", { source: "csv" });
    await enter(ashId, "Internet", "2031-03-04T09:00:00Z", { source: "repeat" });
    await enter(ashId, "Mistake", "2031-03-05T09:00:00Z", {
      deletedAt: new Date("2031-03-05T10:00:00Z"),
    });
    // Another adult's payment split with Ash counts in Ash's budget, but Ash didn't enter it.
    await enter(seed.ids.adult, "Market", "2031-03-06T09:00:00Z", { sharedWith: ashId });
    const after = await budgetsOf(ash);
    const last = after.find((budget) => budget.mine)?.lastEntry;
    expect(last?.payee).toBe("Tesco");
    expect(last?.enteredAt.toString()).toBe("2031-03-03T09:00:00Z");
    expect(after.filter((budget) => !budget.mine).map((budget) => budget.lastEntry)).toEqual(
      after.filter((budget) => !budget.mine).map(() => undefined),
    );
    const adults = await budgetsOf(seed.adult);
    expect(adults.find((budget) => budget.mine)?.lastEntry?.payee).toBe("Market");
  });
});
