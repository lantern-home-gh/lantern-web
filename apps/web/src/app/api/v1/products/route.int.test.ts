// route.int.test.ts: /api/v1/products: every role and a display read the products; adults rename, recategorize, merge,
// and delete them, while a child, the contributor, and a display without a PIN can't.

// A rename keeps the old name finding the product and refuses another product's; a merge moves items and names; a
// delete unlinks items and frees the name; and each write is audited and announced.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { findOrCreateProduct, getDb } from "@app/core";
import { productKey, productSchema, productsResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { POST as MERGE } from "./[id]/merge/route";
import { DELETE, PATCH } from "./[id]/route";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

const db = getDb();
let seed: EventSeed;
let listId: string;

beforeAll(async () => {
  seed = await seedCalendar();
  listId = (
    await db.list.create({
      data: { name: "Grocery", color: "lime", icon: "🛒", type: "grocery", sortOrder: 0 },
    })
  ).id;
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * Finds or makes a product for a name, as an item write does.
 *
 * @param text - The name as written.
 * @returns The product's id.
 */
const product = async (text: string): Promise<string> => {
  const id = await db.$transaction((tx) => findOrCreateProduct(tx, text, "produce"));
  if (id === null) throw new Error(`"${text}" has nothing to key on.`);
  return id;
};

/**
 * Adds a grocery item naming a product.
 *
 * @param text - The item's text.
 * @param productId - Its product.
 * @returns The item's id.
 */
const item = async (text: string, productId: string): Promise<string> =>
  (await db.listItem.create({ data: { listId, text, productId, sortOrder: 0 } })).id;

describe("/api/v1/products", () => {
  it("answers 401 without credentials, and shows every role but the contributor, and a display the products", async () => {
    await product("Bananas");
    expect((await call(GET, "GET", "/api/v1/products")).status).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      const response = await call(GET, "GET", "/api/v1/products", { principal });
      expect(response.status).toBe(200);
      expect(productsResponseSchema.parse(await response.json()).map((p) => p.name)).toContain(
        "Bananas",
      );
    }
    // The contributor reads only what Photos needs (APP-5).
    expect(
      (await call(GET, "GET", "/api/v1/products", { principal: seed.contributor })).status,
    ).toBe(403);
  });

  it("LST-10: finds a product by any way of writing its name", async () => {
    const eggs = await product("2 large eggs");
    expect(await product("eggs, large")).toBe(eggs);
    expect(await product("Eggs")).toBe(eggs);
    expect((await db.product.findUniqueOrThrow({ where: { id: eggs } })).name).toBe("eggs");
  });

  // Merges and renames must stick: the old names keep finding the product, or the next add re-creates it.
  it("LST-10: renames and recategorizes, keeping the old name, and refuses another product's name", async () => {
    const scallions = await product("scallions");
    const leeks = await product("leeks");
    const renamed = await call(PATCH, "PATCH", `/api/v1/products/${scallions}`, {
      principal: seed.adult,
      params: { id: scallions },
      body: { name: "Spring onions", category: "produce" },
    });
    expect(renamed.status).toBe(200);
    expect(productSchema.parse(await renamed.json())).toMatchObject({
      name: "Spring onions",
      category: "produce",
    });
    expect(await product("scallions")).toBe(scallions);
    expect(await product("spring onions")).toBe(scallions);
    const taken = await call(PATCH, "PATCH", `/api/v1/products/${leeks}`, {
      principal: seed.adult,
      params: { id: leeks },
      body: { name: "Scallions" },
    });
    expect(taken.status).toBe(409);
    expect(await taken.json()).toMatchObject({ code: "product_exists" });
    // The list carries every product's keys, so the page can find who holds the name and offer the merge.
    const listed = productsResponseSchema.parse(
      await (await call(GET, "GET", "/api/v1/products", { principal: seed.adult })).json(),
    );
    expect(listed.find((row) => row.keys.includes(productKey("Scallions")))?.id).toBe(scallions);
    const blank = await call(PATCH, "PATCH", `/api/v1/products/${leeks}`, {
      principal: seed.adult,
      params: { id: leeks },
      body: { name: "!!!" },
    });
    expect(await blank.json()).toMatchObject({ code: "invalid_name" });
  });

  it("LST-10: merges one product into another: its items and names move, and the later last bought stays", async () => {
    const coriander = await product("coriander");
    const cilantro = await product("cilantro");
    const itemId = await item("cilantro", cilantro);
    await db.product.update({
      where: { id: cilantro },
      data: { lastBoughtAt: new Date("2031-03-10T09:00:00Z") },
    });
    const merged = await call(MERGE, "POST", `/api/v1/products/${cilantro}/merge`, {
      principal: seed.adult,
      params: { id: cilantro },
      body: { into: coriander },
    });
    expect(merged.status).toBe(200);
    expect(productSchema.parse(await merged.json())).toMatchObject({
      id: coriander,
      name: "coriander",
    });
    expect((await db.listItem.findUniqueOrThrow({ where: { id: itemId } })).productId).toBe(
      coriander,
    );
    expect(
      (
        await db.product.findUniqueOrThrow({ where: { id: coriander } })
      ).lastBoughtAt?.toISOString(),
    ).toBe("2031-03-10T09:00:00.000Z");
    expect(await product("cilantro")).toBe(coriander);
    const listed = productsResponseSchema.parse(
      await (await call(GET, "GET", "/api/v1/products", { principal: seed.adult })).json(),
    );
    expect(listed.some((row) => row.id === cilantro)).toBe(false);
    const self = await call(MERGE, "POST", `/api/v1/products/${coriander}/merge`, {
      principal: seed.adult,
      params: { id: coriander },
      body: { into: coriander },
    });
    expect(await self.json()).toMatchObject({ code: "same_product" });
    // Into a product gone (cilantro was merged away), or from one, is a 404.
    for (const [from, to] of [
      [coriander, cilantro],
      [cilantro, coriander],
    ] as const) {
      const gone = await call(MERGE, "POST", `/api/v1/products/${from}/merge`, {
        principal: seed.adult,
        params: { id: from },
        body: { into: to },
      });
      expect(gone.status).toBe(404);
    }
  });

  it("LST-10: deletes a product: its items keep their text, and the name makes a product afresh", async () => {
    const kale = await product("kale");
    const itemId = await item("kale", kale);
    const deleted = await call(DELETE, "DELETE", `/api/v1/products/${kale}`, {
      principal: seed.adult,
      params: { id: kale },
    });
    expect(deleted.status).toBe(204);
    expect(await db.listItem.findUniqueOrThrow({ where: { id: itemId } })).toMatchObject({
      text: "kale",
      productId: null,
    });
    expect(await product("kale")).not.toBe(kale);
    const again = await call(DELETE, "DELETE", `/api/v1/products/${kale}`, {
      principal: seed.adult,
      params: { id: kale },
    });
    expect(again.status).toBe(404);
    expect(
      (await db.auditLog.findMany({ where: { entity: "product" } })).map((row) => row.action),
    ).toEqual(expect.arrayContaining(["product.update", "product.merge", "product.delete"]));
    await vi.waitFor(() => {
      expect(seed.notices.some((notice) => notice.entities.includes("product"))).toBe(true);
    });
  });

  it("refuses a child, the contributor, and a display without a PIN", async () => {
    const lemons = await product("lemons");
    const limes = await product("limes");
    expect(
      (
        await call(MERGE, "POST", `/api/v1/products/${limes}/merge`, {
          params: { id: limes },
          body: { into: lemons },
        })
      ).status,
    ).toBe(401);
    for (const principal of [seed.child, seed.contributor]) {
      const merge = await call(MERGE, "POST", `/api/v1/products/${limes}/merge`, {
        principal,
        params: { id: limes },
        body: { into: lemons },
      });
      expect(merge.status).toBe(403);
      const patch = await call(PATCH, "PATCH", `/api/v1/products/${lemons}`, {
        principal,
        params: { id: lemons },
        body: { category: "produce" },
      });
      expect(patch.status).toBe(403);
      const removed = await call(DELETE, "DELETE", `/api/v1/products/${lemons}`, {
        principal,
        params: { id: lemons },
      });
      expect(removed.status).toBe(403);
    }
    const display = await call(PATCH, "PATCH", `/api/v1/products/${lemons}`, {
      principal: seed.display,
      params: { id: lemons },
      body: { category: "produce" },
    });
    expect(await display.json()).toMatchObject({ code: "pin_required" });
    const displayMerge = await call(MERGE, "POST", `/api/v1/products/${limes}/merge`, {
      principal: seed.display,
      params: { id: limes },
      body: { into: lemons },
    });
    expect(await displayMerge.json()).toMatchObject({ code: "pin_required" });
  });
});
