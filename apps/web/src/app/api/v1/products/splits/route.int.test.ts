// route.int.test.ts: /api/v1/products/splits: every role but the contributor reads the names that may be several
// things; adults split one into its parts or keep it whole, while a child, the contributor, and a display can't.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { productKey, productSplitsResponseSchema } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { POST as KEEP } from "./[id]/keep/route";
import { POST as SPLIT } from "./[id]/split/route";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

const db = getDb();
let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
});

beforeEach(async () => {
  await db.productSplit.deleteMany();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * Leaves a name waiting under Possibly two things, as the rules' check would.
 *
 * @param name - The product's name.
 * @param parts - The parts proposed.
 * @returns The name's row id and its product's id.
 */
async function waiting(name: string, parts: string[]): Promise<{ id: string; product: string }> {
  const product = await db.product.create({ data: { name, keys: { create: { key: name } } } });
  const row = await db.productSplit.create({
    data: {
      key: productKey(name),
      productId: product.id,
      parts,
      joiner: "and",
      status: "open",
      judge: "rules",
    },
  });
  return { id: row.id, product: product.id };
}

describe("/api/v1/products/splits", () => {
  it("LST-12: shows every role but the contributor, and a display, the names waiting", async () => {
    await waiting("chicken and dumpling", ["chicken", "dumplings"]);
    expect((await call(GET, "GET", "/api/v1/products/splits")).status).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      const response = await call(GET, "GET", "/api/v1/products/splits", { principal });
      expect(response.status).toBe(200);
      expect(productSplitsResponseSchema.parse(await response.json())).toEqual([
        expect.objectContaining({
          name: "chicken and dumpling",
          parts: ["chicken", "dumplings"],
          joiner: "and",
          uses: 0,
        }),
      ]);
    }
    const contributor = { principal: seed.contributor };
    expect((await call(GET, "GET", "/api/v1/products/splits", contributor)).status).toBe(403);
  });

  it("LST-12: an adult splits a name into its parts; a child and a display without a PIN can't", async () => {
    const { id, product } = await waiting("rice and beans", ["rice", "beans"]);
    const path = `/api/v1/products/splits/${id}/split`;
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await call(SPLIT, "POST", path, { principal, params: { id } })).status).toBe(403);
    }
    expect(
      (await call(SPLIT, "POST", path, { principal: seed.adult, params: { id } })).status,
    ).toBe(204);
    expect(
      (await db.product.findUniqueOrThrow({ where: { id: product } })).deletedAt,
    ).not.toBeNull();
    expect(await db.productSplit.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: "split",
      decidedById: seed.ids.adult,
    });
    expect(
      (await call(SPLIT, "POST", path, { principal: seed.adult, params: { id } })).status,
    ).toBe(404);
  });

  it("LST-12: an adult keeps a name whole, and it no longer waits", async () => {
    const { id } = await waiting("bread and butter pickles", ["bread", "butter pickles"]);
    const path = `/api/v1/products/splits/${id}/keep`;
    expect((await call(KEEP, "POST", path, { principal: seed.child, params: { id } })).status).toBe(
      403,
    );
    expect((await call(KEEP, "POST", path, { principal: seed.adult, params: { id } })).status).toBe(
      204,
    );
    expect((await db.productSplit.findUniqueOrThrow({ where: { id } })).status).toBe("kept");
    const listed = await call(GET, "GET", "/api/v1/products/splits", { principal: seed.adult });
    expect(productSplitsResponseSchema.parse(await listed.json())).toEqual([]);
  });
});
