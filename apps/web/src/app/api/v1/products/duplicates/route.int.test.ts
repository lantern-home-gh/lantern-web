// route.int.test.ts: /api/v1/products/duplicates: every role but the contributor reads the pairs the AI found close;
// adults merge one or keep it apart, while a child and the contributor can't; Find duplicates needs AI on.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { productPairsResponseSchema } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { POST as MERGE } from "./[id]/merge/route";
import { POST as NOT_SAME } from "./[id]/not-same/route";
import { POST as FIND } from "./find/route";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

const db = getDb();
let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
});

beforeEach(async () => {
  await db.productPair.deleteMany();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * Leaves a close pair of two new products waiting, as the AI's check would.
 *
 * @param a - One product's name.
 * @param b - The other's.
 * @returns The pair's id and the products' ids, the lower first.
 */
async function pair(a: string, b: string): Promise<{ id: string; first: string; second: string }> {
  const ids = [
    (await db.product.create({ data: { name: a, keys: { create: { key: a } } } })).id,
    (await db.product.create({ data: { name: b, keys: { create: { key: b } } } })).id,
  ].sort();
  const [first = "", second = ""] = ids;
  const row = await db.productPair.create({
    data: {
      productId: first,
      otherId: second,
      productName: a,
      otherName: b,
      verdict: "close",
      status: "open",
    },
  });
  return { id: row.id, first, second };
}

describe("/api/v1/products/duplicates", () => {
  it("AI-7: shows every role but the contributor, and a display, the pairs waiting", async () => {
    await pair("parmesan", "parmesan cheese");
    expect((await call(GET, "GET", "/api/v1/products/duplicates")).status).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      const response = await call(GET, "GET", "/api/v1/products/duplicates", { principal });
      expect(response.status).toBe(200);
      const pairs = productPairsResponseSchema.parse(await response.json());
      expect(pairs.map((waiting) => waiting.products.map((side) => side.name).sort())).toEqual([
        ["parmesan", "parmesan cheese"],
      ]);
    }
    const contributor = { principal: seed.contributor };
    expect((await call(GET, "GET", "/api/v1/products/duplicates", contributor)).status).toBe(403);
  });

  it("AI-7: an adult merges a pair into the product chosen; a child and a display without a PIN can't", async () => {
    const { id, first, second } = await pair("scallions", "scallion");
    const path = `/api/v1/products/duplicates/${id}/merge`;
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      const refused = await call(MERGE, "POST", path, {
        principal,
        params: { id },
        body: { into: first },
      });
      expect(refused.status).toBe(403);
    }
    const merged = await call(MERGE, "POST", path, {
      principal: seed.adult,
      params: { id },
      body: { into: second },
    });
    expect(merged.status).toBe(204);
    expect((await db.product.findUniqueOrThrow({ where: { id: first } })).deletedAt).not.toBeNull();
    const again = await call(MERGE, "POST", path, {
      principal: seed.adult,
      params: { id },
      body: { into: second },
    });
    expect(again.status).toBe(404);
  });

  it("AI-7: refuses a merge into a product outside the pair", async () => {
    const { id } = await pair("chickpeas", "chick peas");
    const response = await call(MERGE, "POST", `/api/v1/products/duplicates/${id}/merge`, {
      principal: seed.adult,
      params: { id },
      body: { into: "0199a7d2-0000-7000-8000-000000000009" },
    });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "not_in_pair" });
  });

  it("AI-7: an adult keeps a pair apart, and it no longer waits", async () => {
    const { id } = await pair("spring onions", "spring onion");
    const path = `/api/v1/products/duplicates/${id}/not-same`;
    expect(
      (await call(NOT_SAME, "POST", path, { principal: seed.child, params: { id } })).status,
    ).toBe(403);
    expect(
      (await call(NOT_SAME, "POST", path, { principal: seed.adult, params: { id } })).status,
    ).toBe(204);
    expect((await db.productPair.findUniqueOrThrow({ where: { id } })).status).toBe("not_same");
    const listed = await call(GET, "GET", "/api/v1/products/duplicates", { principal: seed.adult });
    expect(productPairsResponseSchema.parse(await listed.json())).toEqual([]);
  });

  // LST-11: the rules need no provider, so Find duplicates works with AI off.
  it("LST-11: Find duplicates is for adults, and queues a check with AI off", async () => {
    await db.aiProvider.deleteMany();
    const path = "/api/v1/products/duplicates/find";
    expect((await call(FIND, "POST", path, { principal: seed.child })).status).toBe(403);
    const queued = await call(FIND, "POST", path, { principal: seed.adult });
    expect(queued.status).toBe(202);
    expect(await queued.json()).toEqual({ queued: true });
  });
});
