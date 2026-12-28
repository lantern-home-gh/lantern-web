// pairs.int.test.ts: merchants marked not the same, and an adult forgetting a payee they taught, never one another
// adult taught or a typed pattern.

// Covers GET and POST /api/v1/budget/merchants/pairs and DELETE /budget/merchants/:id/aliases/:aliasId.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { budgetMerchantPairsResponseSchema, budgetMerchantSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./pairs/route";
import { DELETE } from "./[id]/aliases/[aliasId]/route";
import { call, seedHousehold, type Seed } from "../../members/test-support";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const db = getDb();
let seed: Seed;

/**
 * Adds a merchant straight to the database.
 *
 * @param name - Its name.
 * @returns Its id.
 */
async function merchant(name: string): Promise<string> {
  return (await db.budgetMerchant.create({ data: { name, nameKey: name.toLowerCase() } })).id;
}

/**
 * Forgets an alias as someone.
 *
 * @param principal - Who asks.
 * @param id - The merchant.
 * @param aliasId - The alias.
 * @returns The response.
 */
function forget(principal: Principal, id: string, aliasId: string) {
  return call(DELETE, "DELETE", `/api/v1/budget/merchants/${id}/aliases/${aliasId}`, {
    principal,
    params: { id, aliasId },
  });
}

beforeAll(async () => {
  seed = await seedHousehold();
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "GBP" } } });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("merchants marked not the same", () => {
  it("BUD-9: refuses a child, the contributor, and displays, elevated too", async () => {
    const [a, b] = [await merchant("Refused A"), await merchant("Refused B")];
    for (const principal of [seed.child, seed.contributor, seed.display, seed.elevatedAdmin]) {
      expect((await call(GET, "GET", "/api/v1/budget/merchants/pairs", { principal })).status).toBe(
        403,
      );
      const marked = await call(POST, "POST", "/api/v1/budget/merchants/pairs", {
        principal,
        body: { merchantIds: [a, b] },
      });
      expect(marked.status).toBe(403);
    }
  });

  // #1830: a pair said not to be the same isn't offered as a merge again.
  it("BUD-9: keeps a pair once, the lower id first, audited, and refuses a merchant with itself", async () => {
    const [a, b] = [await merchant("Costco"), await merchant("Costco Wholesale")];
    for (const ids of [
      [b, a],
      [a, b],
    ]) {
      const marked = await call(POST, "POST", "/api/v1/budget/merchants/pairs", {
        principal: seed.adult,
        body: { merchantIds: ids },
      });
      expect(marked.status).toBe(204);
    }
    const listed = budgetMerchantPairsResponseSchema.parse(
      await (
        await call(GET, "GET", "/api/v1/budget/merchants/pairs", { principal: seed.admin })
      ).json(),
    );
    expect(listed.pairs).toEqual([
      { merchantAId: [a, b].sort()[0], merchantBId: [a, b].sort()[1] },
    ]);
    expect(await db.auditLog.count({ where: { action: "budget.merchant.not_same" } })).toBe(2);
    const self = await call(POST, "POST", "/api/v1/budget/merchants/pairs", {
      principal: seed.adult,
      body: { merchantIds: [a, a] },
    });
    expect(self.status).toBe(422);
  });
});

describe("forgetting a learned alias", () => {
  it("BUD-9: forgets one's own, and answers 404 for another adult's or a typed pattern", async () => {
    const id = await merchant("Greenleaf");
    const alias = (data: { pattern: string; learned: boolean; addedByMemberId: string }) =>
      db.budgetMerchantAlias.create({ data: { merchantId: id, kind: "exact", ...data } });
    const mine = await alias({
      pattern: "greenleaf bath",
      learned: true,
      addedByMemberId: seed.ids.adult,
    });
    const theirs = await alias({
      pattern: "greenleaf bristol",
      learned: true,
      addedByMemberId: seed.ids.admin,
    });
    const typed = await alias({
      pattern: "greenleaf",
      learned: false,
      addedByMemberId: seed.ids.admin,
    });
    // Another adult's learned alias and a typed pattern answer as missing, so nobody learns of the other's.
    expect((await forget(seed.adult, id, theirs.id)).status).toBe(404);
    expect((await forget(seed.adult, id, typed.id)).status).toBe(404);
    expect((await forget(seed.child, id, mine.id)).status).toBe(403);
    const forgotten = await forget(seed.adult, id, mine.id);
    expect(forgotten.status).toBe(200);
    expect(
      budgetMerchantSchema.parse(await forgotten.json()).aliases.map((each) => each.pattern),
    ).toEqual(["greenleaf"]);
    const left = await db.budgetMerchantAlias.findMany({ where: { merchantId: id } });
    expect(left.map((each) => each.pattern).sort()).toEqual(["greenleaf", "greenleaf bristol"]);
  });
});
