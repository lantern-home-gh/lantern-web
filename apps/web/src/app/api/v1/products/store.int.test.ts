// store.int.test.ts: a product's own store through the routes: setting, changing, and clearing it moves only its
// unchecked items; adds take it unless they name one; deleting a store and merging leave products as they should.

// Also the refusals: a store that isn't live, a child, the contributor, and a display without a PIN; an add that holds
// its product while the store is deleted, whose item the delete still frees; and one on another list that the move
// still finds.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import {
  listItemSchema,
  parseIngredientLines,
  productSchema,
  productsResponseSchema,
  type ListItem,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { POST as ADD_ITEM } from "../lists/[id]/items/route";
import { POST as TO_GROCERY } from "../meal-plan/to-grocery/route";
import { DELETE as DELETE_STORE } from "../stores/[id]/route";
import { POST as MERGE } from "./[id]/merge/route";
import { PATCH } from "./[id]/route";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

const db = getDb();
let seed: EventSeed;
let grocery: string;
let second: string;
let club: string;
let shop: string;
let closed: string;

beforeAll(async () => {
  seed = await seedCalendar();
  const list = async (name: string, sortOrder: number) =>
    (
      await db.list.create({
        data: { name, color: "lime", icon: "🛒", type: "grocery", sortOrder },
      })
    ).id;
  grocery = await list("Grocery", 0);
  second = await list("Party", 1);
  const store = async (name: string, sortOrder: number, deletedAt: Date | null = null) =>
    (await db.store.create({ data: { name, sortOrder, deletedAt } })).id;
  club = await store("Warehouse club", 0);
  shop = await store("Corner shop", 1);
  closed = await store("Closed down", 2, new Date());
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

const patchProduct = (id: string, body: unknown, principal = seed.adult) =>
  call(PATCH, "PATCH", `/api/v1/products/${id}`, { principal, params: { id }, body });

/**
 * Adds an item through the route, as quick add, a suggestion, or the item editor sends it.
 *
 * @param listId - The list.
 * @param body - The item.
 * @returns The item as answered.
 */
async function addItem(listId: string, body: Record<string, unknown>): Promise<ListItem> {
  const response = await call(ADD_ITEM, "POST", `/api/v1/lists/${listId}/items`, {
    principal: seed.adult,
    body,
    params: { id: listId },
  });
  expect(response.status).toBe(201);
  return listItemSchema.parse(await response.json());
}

/**
 * The product an item names.
 *
 * @param item - The item.
 * @returns Its product's id.
 * @throws Error for an item without one.
 */
function productOf(item: ListItem): string {
  if (item.product == null) throw new Error(`"${item.text}" has no product.`);
  return item.product.id;
}

/**
 * The stores items are for now, from the database.
 *
 * @param items - The items.
 * @returns Each one's store, in order.
 */
async function storesOf(...items: ListItem[]): Promise<(string | null)[]> {
  const rows = await db.listItem.findMany({ where: { id: { in: items.map((item) => item.id) } } });
  return items.map((item) => rows.find((row) => row.id === item.id)?.storeId ?? null);
}

/**
 * The problem code a refusal carries.
 *
 * @param response - The response, which must be a 422.
 * @returns Its code.
 */
async function refusal(response: Response): Promise<string> {
  expect(response.status).toBe(422);
  return ((await response.json()) as { code: string }).code;
}

describe("LST-9: a product's own store", () => {
  it("moves only its unchecked items, on every list, when it is set, changed, and cleared", async () => {
    const milk = await addItem(grocery, { text: "Milk" });
    const productId = productOf(milk);
    const party = await addItem(second, { text: "2 l milk" });
    // An item pinned to another store moves with its product too.
    const pinned = await addItem(second, { text: "milk", storeId: shop });
    const bought = await addItem(grocery, { text: "Milk" });
    await db.listItem.update({
      where: { id: bought.id },
      data: { checked: true, checkedAt: new Date() },
    });
    const bread = await addItem(grocery, { text: "Bread" });

    const set = await patchProduct(productId, { storeId: club });
    expect(set.status).toBe(200);
    expect(productSchema.parse(await set.json()).storeId).toBe(club);
    expect(await storesOf(milk, party, pinned, bought, bread)).toEqual([
      club,
      club,
      club,
      null,
      null,
    ]);

    expect((await patchProduct(productId, { storeId: shop })).status).toBe(200);
    expect(await storesOf(milk, party, pinned, bought, bread)).toEqual([
      shop,
      shop,
      shop,
      null,
      null,
    ]);

    // The same store again moves nothing: an item since pinned elsewhere stays where it is.
    await db.listItem.update({ where: { id: pinned.id }, data: { storeId: club } });
    expect((await patchProduct(productId, { storeId: shop })).status).toBe(200);
    expect(await storesOf(pinned)).toEqual([club]);

    const cleared = await patchProduct(productId, { storeId: null });
    expect(productSchema.parse(await cleared.json()).storeId).toBeNull();
    expect(await storesOf(milk, party, pinned, bought)).toEqual([null, null, null, null]);

    await patchProduct(productId, { storeId: club });
    const listed = productsResponseSchema.parse(
      await (await call(GET, "GET", "/api/v1/products", { principal: seed.display })).json(),
    );
    expect(listed.find((product) => product.id === productId)?.storeId).toBe(club);
    expect(listed.find((product) => product.id === productOf(bread))?.storeId).toBeNull();
    expect(
      (await db.auditLog.findMany({ where: { entity: "product", entityId: productId } })).length,
    ).toBeGreaterThan(0);
    await vi.waitFor(() => {
      expect(
        seed.notices.some(
          (notice) => notice.entities.includes("product") && notice.entities.includes("list_item"),
        ),
      ).toBe(true);
    });
  });

  it("adds an item for its product's store by quick add, a suggestion, and adding meals, unless one is given", async () => {
    const guac = productOf(await addItem(grocery, { text: "Guacamole" }));
    expect((await patchProduct(guac, { storeId: club })).status).toBe(200);

    // Quick add, as typed; a suggestion, the product's name with the amount typed.
    expect((await addItem(grocery, { text: "2 guacamole" })).storeId).toBe(club);
    const suggested = await addItem(second, {
      text: "Guacamole",
      quantity: 2,
      unit: null,
      note: null,
      assigneeId: null,
    });
    expect(suggested.storeId).toBe(club);
    // Added for another store, or for any, it keeps that; a new product has none.
    expect((await addItem(grocery, { text: "guacamole", storeId: shop })).storeId).toBe(shop);
    expect((await addItem(grocery, { text: "guacamole", storeId: null })).storeId).toBeNull();
    expect((await addItem(grocery, { text: "Salsa verde" })).storeId).toBeNull();

    // Adding meals: a new item takes its product's store; one merged into keeps its own.
    const recipe = await db.recipe.create({
      data: {
        title: "Nachos",
        servings: 2,
        ingredients: parseIngredientLines(["200 g guacamole", "1 bag tortilla chips"]),
      },
    });
    const add = async (listId: string) => {
      const response = await call(TO_GROCERY, "POST", "/api/v1/meal-plan/to-grocery", {
        principal: seed.child,
        body: { listId, source: { kind: "recipe", recipeId: recipe.id } },
      });
      expect(response.status).toBe(200);
      return db.listItem.findMany({ where: { listId, deletedAt: null } });
    };
    const fresh = await db.list.create({
      data: { name: "Nachos night", color: "lime", icon: "🛒", type: "grocery", sortOrder: 2 },
    });
    const added = await add(fresh.id);
    expect(added.find((row) => row.productId === guac)?.storeId).toBe(club);
    expect(added.find((row) => row.text.toLowerCase().includes("chips"))?.storeId).toBeNull();

    const shopping = await db.list.create({
      data: { name: "Shopping", color: "lime", icon: "🛒", type: "grocery", sortOrder: 3 },
    });
    const own = await addItem(shopping.id, {
      text: "Guacamole",
      quantity: 100,
      unit: "g",
      storeId: shop,
    });
    await add(shopping.id);
    const merged = await db.listItem.findUniqueOrThrow({ where: { id: own.id } });
    expect([merged.quantity, merged.storeId]).toEqual([300, shop]);
  });

  it("refuses a store that doesn't exist or was deleted", async () => {
    const eggs = productOf(await addItem(grocery, { text: "Eggs" }));
    expect(
      await refusal(await patchProduct(eggs, { storeId: "0190f3a0-0000-7000-8000-00000000dfff" })),
    ).toBe("unknown_store");
    expect(await refusal(await patchProduct(eggs, { storeId: closed }))).toBe("unknown_store");
    expect((await db.product.findUniqueOrThrow({ where: { id: eggs } })).storeId).toBeNull();
  });

  it("clears a deleted store from its products and their items", async () => {
    const market = (await db.store.create({ data: { name: "Market", sortOrder: 3 } })).id;
    const plums = await addItem(grocery, { text: "Plums" });
    const apricots = await addItem(second, { text: "Apricots" });
    await patchProduct(productOf(plums), { storeId: market });
    await patchProduct(productOf(apricots), { storeId: market });
    const removed = await call(DELETE_STORE, "DELETE", `/api/v1/stores/${market}`, {
      principal: seed.adult,
      params: { id: market },
    });
    expect(removed.status).toBe(204);
    const products = await db.product.findMany({
      where: { id: { in: [productOf(plums), productOf(apricots)] } },
    });
    expect(products.map((product) => product.storeId)).toEqual([null, null]);
    expect(await storesOf(plums, apricots)).toEqual([null, null]);
    // And the next one added is for any store.
    expect((await addItem(grocery, { text: "plums" })).storeId).toBeNull();
  });

  // The delete clears products before items: an add holding its product for share, as createListItem does, reads the
  // store before the delete reaches the product, and its item is still freed once it commits.
  it("frees an item added for its product's store while the store is deleted", async () => {
    const stall = (await db.store.create({ data: { name: "Stall", sortOrder: 4 } })).id;
    const figs = productOf(await addItem(grocery, { text: "Figs" }));
    await patchProduct(figs, { storeId: stall });
    let held: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      held = resolve;
    });
    const adding = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "product" WHERE "id" = ${figs}::uuid FOR SHARE`;
      held();
      await tx.$executeRaw`SELECT pg_sleep(0.3)`;
      const { storeId } = await tx.product.findUniqueOrThrow({ where: { id: figs } });
      return tx.listItem.create({
        data: { listId: grocery, text: "Figs", productId: figs, storeId, sortOrder: -1000 },
      });
    });
    await holding;
    const deleting = call(DELETE_STORE, "DELETE", `/api/v1/stores/${stall}`, {
      principal: seed.adult,
      params: { id: stall },
    });
    const [item, removed] = await Promise.all([adding, deleting]);
    expect(item.storeId).toBe(stall);
    expect(removed.status).toBe(204);
    expect((await db.listItem.findUniqueOrThrow({ where: { id: item.id } })).storeId).toBeNull();
  });

  // #657's review: a change of store takes no list lock once it holds the product. An add that held the product
  // meanwhile, on a list the change never locked, has committed by then, so the move still finds its item.
  it("moves an item added on another list while the change waits for its product", async () => {
    const dates = productOf(await addItem(grocery, { text: "Dates" }));
    const picnic = (
      await db.list.create({
        data: { name: "Picnic", color: "lime", icon: "🛒", type: "grocery", sortOrder: 5 },
      })
    ).id;
    let held: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      held = resolve;
    });
    // As createListItem does: the list, then the product for share, then the item.
    const adding = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "list" WHERE "id" = ${picnic}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "product" WHERE "id" = ${dates}::uuid FOR SHARE`;
      held();
      await tx.$executeRaw`SELECT pg_sleep(0.3)`;
      return tx.listItem.create({
        data: { listId: picnic, text: "Dates", productId: dates, sortOrder: -1000 },
      });
    });
    await holding;
    const [item, changed] = await Promise.all([adding, patchProduct(dates, { storeId: club })]);
    expect(changed.status).toBe(200);
    expect((await db.listItem.findUniqueOrThrow({ where: { id: item.id } })).storeId).toBe(club);
  });

  it("keeps the kept product's store, or none, when merging; the moved items keep theirs", async () => {
    const merge = (id: string, into: string) =>
      call(MERGE, "POST", `/api/v1/products/${id}/merge`, {
        principal: seed.adult,
        params: { id },
        body: { into },
      });
    const scallions = await addItem(grocery, { text: "Scallions" });
    const onions = productOf(await addItem(grocery, { text: "Spring onions" }));
    await patchProduct(productOf(scallions), { storeId: club });
    await patchProduct(onions, { storeId: shop });
    const kept = await merge(productOf(scallions), onions);
    expect(productSchema.parse(await kept.json()).storeId).toBe(shop);
    expect(await storesOf(scallions)).toEqual([club]);

    const chives = productOf(await addItem(grocery, { text: "Chives" }));
    const herbs = productOf(await addItem(grocery, { text: "Mixed herbs" }));
    await patchProduct(chives, { storeId: club });
    expect(productSchema.parse(await (await merge(chives, herbs)).json()).storeId).toBeNull();
  });

  it("refuses a child, the contributor, and a display without a PIN", async () => {
    const lemons = productOf(await addItem(grocery, { text: "Lemons" }));
    expect(
      (
        await call(PATCH, "PATCH", `/api/v1/products/${lemons}`, {
          params: { id: lemons },
          body: { storeId: club },
        })
      ).status,
    ).toBe(401);
    for (const principal of [seed.child, seed.contributor]) {
      expect((await patchProduct(lemons, { storeId: club }, principal)).status).toBe(403);
    }
    expect(
      await (await patchProduct(lemons, { storeId: club }, seed.display)).json(),
    ).toMatchObject({ code: "pin_required" });
    expect((await db.product.findUniqueOrThrow({ where: { id: lemons } })).storeId).toBeNull();
  });
});
