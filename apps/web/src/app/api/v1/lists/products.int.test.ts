// products.int.test.ts: grocery items name their products through the item routes: every way of writing a name finds
// one product; a rename relinks without renaming the product; a check sets last bought once.

// Moving an item recategorizes its product everywhere; grocery items take notes; a list's type change gives or takes
// products; and a product's rename or delete shows on its items.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { listItemSchema, listSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { DELETE as DELETE_PRODUCT, PATCH as PATCH_PRODUCT } from "../products/[id]/route";
import { PATCH as PATCH_LIST } from "./[id]/route";
import { PATCH as PATCH_ITEM } from "./[id]/items/[itemId]/route";
import { POST as ADD_ITEM } from "./[id]/items/route";
import { GET as BOARD } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

const db = getDb();
let seed: EventSeed;
let groceryId: string;
let otherGroceryId: string;
let genericId: string;

beforeAll(async () => {
  seed = await seedCalendar();
  const list = (name: string, type: "grocery" | "generic", sortOrder: number) =>
    db.list.create({ data: { name, color: "lime", icon: "🛒", type, sortOrder } });
  groceryId = (await list("Grocery", "grocery", 0)).id;
  otherGroceryId = (await list("Market", "grocery", 1)).id;
  genericId = (await list("Camping", "generic", 2)).id;
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * Adds an item and reads it back.
 *
 * @param listId - The list.
 * @param body - The item.
 * @param principal - Who adds it.
 * @returns The item.
 */
const add = async (listId: string, body: unknown, principal: Principal = seed.adult) => {
  const response = await call(ADD_ITEM, "POST", `/api/v1/lists/${listId}/items`, {
    principal,
    body,
    params: { id: listId },
  });
  expect(response.status, await response.clone().text()).toBe(201);
  return listItemSchema.parse(await response.json());
};

/**
 * Changes an item.
 *
 * @param listId - The list.
 * @param itemId - The item.
 * @param body - The patch.
 * @param principal - Who changes it.
 * @returns The response.
 */
const patch = (listId: string, itemId: string, body: unknown, principal: Principal = seed.adult) =>
  call(PATCH_ITEM, "PATCH", `/api/v1/lists/${listId}/items/${itemId}`, {
    principal,
    body,
    params: { id: listId, itemId },
  });

/**
 * One item as the board shows it now.
 *
 * @param itemId - The item.
 * @returns It.
 */
const onBoard = async (itemId: string) => {
  const lists = listSchema
    .array()
    .parse(await (await call(BOARD, "GET", "/api/v1/lists", { principal: seed.adult })).json());
  return lists.flatMap((list) => list.items).find((item) => item.id === itemId);
};

describe("LST-10: grocery items and their products", () => {
  it("names one product for every way of writing a name, and none off grocery lists", async () => {
    const eggs = await add(groceryId, { text: "eggs", quantity: 6 });
    const more = await add(otherGroceryId, { text: "Eggs" });
    expect(eggs.product?.name).toBe("eggs");
    expect(more.product?.id).toBe(eggs.product?.id);
    const tent = await add(genericId, { text: "Tent" });
    expect(tent.product ?? null).toBeNull();
  });

  it("keeps a grocery item's note, and refuses one on a generic list", async () => {
    const milk = await add(groceryId, { text: "milk", note: "semi-skimmed" });
    expect(milk).toMatchObject({ note: "semi-skimmed", category: "dairy_eggs" });
    const refused = await call(ADD_ITEM, "POST", `/api/v1/lists/${genericId}/items`, {
      principal: seed.adult,
      body: { text: "Matches", note: "waterproof" },
      params: { id: genericId },
    });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ code: "not_a_todo" });
  });

  // Editing an item's name never renames its product, which other lists and recipes share.
  it("relinks a renamed item to the new name's product, and keeps it for the same name", async () => {
    const item = await add(groceryId, { text: "Flour" });
    const same = listItemSchema.parse(
      await (await patch(groceryId, item.id, { text: "flour" })).json(),
    );
    expect(same.product?.id).toBe(item.product?.id);
    const other = listItemSchema.parse(
      await (await patch(groceryId, item.id, { text: "Rye flour" })).json(),
    );
    expect(other.product?.name).toBe("Rye flour");
    expect(other.product?.id).not.toBe(item.product?.id);
    expect(
      (await db.product.findUniqueOrThrow({ where: { id: item.product?.id ?? "" } })).name,
    ).toBe("Flour");
  });

  // LST-10: a line that names nothing readable has no product; a rename to one mustn't keep naming the old product.
  it("unlinks an item renamed to a name with nothing to key on", async () => {
    const item = await add(groceryId, { text: "Paprika" });
    expect(item.product).not.toBeNull();
    const renamed = listItemSchema.parse(
      await (await patch(groceryId, item.id, { text: "???" })).json(),
    );
    expect(renamed.product ?? null).toBeNull();
  });

  it("sets the product's last bought on the first check, and leaves it on a replay", async () => {
    const item = await add(groceryId, { text: "Butter" });
    const checked = listItemSchema.parse(
      await (await patch(groceryId, item.id, { checked: true })).json(),
    );
    const bought = (await db.product.findUniqueOrThrow({ where: { id: item.product?.id ?? "" } }))
      .lastBoughtAt;
    expect(bought?.getTime()).toBe(checked.checkedAt?.epochMilliseconds);
    await patch(groceryId, item.id, { checked: true });
    expect(
      (await db.product.findUniqueOrThrow({ where: { id: item.product?.id ?? "" } })).lastBoughtAt,
    ).toEqual(bought);
  });

  it("recategorizes the product when an adult moves an item, on every list, and refuses a child", async () => {
    const here = await add(groceryId, { text: "Sparklers" });
    const there = await add(otherGroceryId, { text: "sparklers" });
    const moved = await patch(groceryId, here.id, { category: "household" });
    expect(moved.status).toBe(200);
    expect((await onBoard(there.id))?.category).toBe("household");
    const child = await patch(groceryId, here.id, { category: "frozen" }, seed.child);
    expect(child.status).toBe(403);
  });

  it("gives a list's items products when it becomes a grocery list, and takes them away after", async () => {
    const list = (
      await db.list.create({
        data: { name: "Picnic", color: "sky", icon: "🧺", type: "generic", sortOrder: 3 },
      })
    ).id;
    const item = await add(list, { text: "Strawberries" });
    expect(item.product ?? null).toBeNull();
    const retype = (type: string) =>
      call(PATCH_LIST, "PATCH", `/api/v1/lists/${list}`, {
        principal: seed.adult,
        body: { type },
        params: { id: list },
      });
    expect((await retype("grocery")).status).toBe(200);
    expect(await onBoard(item.id)).toMatchObject({
      product: { name: "Strawberries" },
      category: "produce",
    });
    expect((await retype("generic")).status).toBe(200);
    expect(await onBoard(item.id)).toMatchObject({ product: null, category: null });
  });

  it("shows a product's rename on its items, and its category after it is deleted", async () => {
    const item = await add(groceryId, { text: "Coriander" });
    const productId = item.product?.id ?? "";
    const renamed = await call(PATCH_PRODUCT, "PATCH", `/api/v1/products/${productId}`, {
      principal: seed.adult,
      params: { id: productId },
      body: { name: "Fresh coriander", category: "produce" },
    });
    expect(renamed.status).toBe(200);
    expect(await onBoard(item.id)).toMatchObject({
      text: "Coriander",
      product: { name: "Fresh coriander" },
      category: "produce",
    });
    const deleted = await call(DELETE_PRODUCT, "DELETE", `/api/v1/products/${productId}`, {
      principal: seed.adult,
      params: { id: productId },
    });
    expect(deleted.status).toBe(204);
    expect(await onBoard(item.id)).toMatchObject({ product: null, category: "produce" });
  });
});
