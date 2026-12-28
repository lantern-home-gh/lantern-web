// store-items.int.test.ts: a grocery item for one store through the item routes: pinned and freed, refused elsewhere
// and for a store that isn't live, and freed when its list stops being a grocery list.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { listItemSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { PATCH as PATCH_LIST } from "./[id]/route";
import { PATCH as PATCH_ITEM } from "./[id]/items/[itemId]/route";
import { POST as ADD_ITEM } from "./[id]/items/route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
let groceryId: string;
let todoId: string;
let shopId: string;
let clubId: string;
let closedId: string;

beforeAll(async () => {
  seed = await seedCalendar();
  const db = getDb();
  groceryId = (
    await db.list.create({
      data: { name: "Grocery", color: "lime", icon: "🛒", type: "grocery", sortOrder: 0 },
    })
  ).id;
  todoId = (
    await db.list.create({
      data: { name: "Jobs", color: "teal", icon: "✅", type: "todo", sortOrder: 1 },
    })
  ).id;
  shopId = (await db.store.create({ data: { name: "Corner shop", sortOrder: 0 } })).id;
  clubId = (await db.store.create({ data: { name: "Warehouse club", sortOrder: 1 } })).id;
  closedId = (
    await db.store.create({ data: { name: "Closed down", sortOrder: 2, deletedAt: new Date() } })
  ).id;
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

const addItem = (listId: string, body: unknown) =>
  call(ADD_ITEM, "POST", `/api/v1/lists/${listId}/items`, {
    principal: seed.adult,
    body,
    params: { id: listId },
  });
const patchItem = (listId: string, itemId: string, body: unknown) =>
  call(PATCH_ITEM, "PATCH", `/api/v1/lists/${listId}/items/${itemId}`, {
    principal: seed.adult,
    body,
    params: { id: listId, itemId },
  });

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

describe("LST-9: a grocery item for one store", () => {
  it("pins an item on create and on change, and frees it to any store with null", async () => {
    const body = {
      id: "0190f3a0-0000-7000-8000-00000000d001",
      text: "Paper towels",
      storeId: clubId,
    };
    const created = await addItem(groceryId, body);
    expect(created.status).toBe(201);
    expect(listItemSchema.parse(await created.json()).storeId).toBe(clubId);
    // A replayed create answers with the item as it is.
    expect(listItemSchema.parse(await (await addItem(groceryId, body)).json()).storeId).toBe(
      clubId,
    );

    const moved = await patchItem(groceryId, body.id, { storeId: shopId });
    expect(listItemSchema.parse(await moved.json()).storeId).toBe(shopId);
    // A change that doesn't name the store keeps it.
    const checked = await patchItem(groceryId, body.id, { checked: true });
    expect(listItemSchema.parse(await checked.json()).storeId).toBe(shopId);
    const freed = await patchItem(groceryId, body.id, { storeId: null });
    expect(listItemSchema.parse(await freed.json()).storeId).toBeNull();
    // An item added without one is for any store.
    const plain = listItemSchema.parse(await (await addItem(groceryId, { text: "Apples" })).json());
    expect(plain.storeId).toBeNull();
  });

  it("refuses a store on another kind of list, and a store that doesn't exist or was deleted", async () => {
    expect(
      await refusal(await addItem(todoId, { text: "Return the drill", storeId: shopId })),
    ).toBe("not_grocery");
    const todo = listItemSchema.parse(
      await (await addItem(todoId, { text: "Call the vet" })).json(),
    );
    expect(await refusal(await patchItem(todoId, todo.id, { storeId: shopId }))).toBe(
      "not_grocery",
    );
    // Null is any store, which every item already is.
    expect((await patchItem(todoId, todo.id, { storeId: null })).status).toBe(200);

    const unknown = "0190f3a0-0000-7000-8000-00000000dfff";
    expect(await refusal(await addItem(groceryId, { text: "Milk", storeId: unknown }))).toBe(
      "unknown_store",
    );
    const item = listItemSchema.parse(await (await addItem(groceryId, { text: "Bread" })).json());
    expect(await refusal(await patchItem(groceryId, item.id, { storeId: closedId }))).toBe(
      "unknown_store",
    );
    expect(await refusal(await addItem(groceryId, { text: "Eggs", storeId: closedId }))).toBe(
      "unknown_store",
    );
  });

  it("takes its items' stores away when a list stops being a grocery list", async () => {
    const db = getDb();
    const list = await db.list.create({
      data: { name: "Party", color: "sky", icon: "🎉", type: "grocery", sortOrder: 2 },
    });
    const item = listItemSchema.parse(
      await (await addItem(list.id, { text: "Balloons", storeId: shopId })).json(),
    );
    const retyped = await call(PATCH_LIST, "PATCH", `/api/v1/lists/${list.id}`, {
      principal: seed.adult,
      body: { type: "generic" },
      params: { id: list.id },
    });
    expect(retyped.status).toBe(200);
    expect((await db.listItem.findUniqueOrThrow({ where: { id: item.id } })).storeId).toBeNull();
  });
});
