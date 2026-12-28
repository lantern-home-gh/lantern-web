// writes.int.test.ts: the list and item writes: who may do what, on a display with and without its editLists toggle or
// an adult's PIN; the default Grocery list staying; replayed creates answering 200 instead of adding twice.

// Checks set as states; and a notice per write, with audit rows for the structural ones only.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { listItemSchema, listSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { DELETE as DELETE_LIST, PATCH as PATCH_LIST } from "./[id]/route";
import { PATCH as PATCH_ITEM } from "./[id]/items/[itemId]/route";
import { POST as ADD_ITEM } from "./[id]/items/route";
import { POST as CREATE_LIST } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
let groceryId: string;
let offDisplay: Principal;
let elevated: Principal;

beforeAll(async () => {
  seed = await seedCalendar();
  groceryId = (
    await getDb().list.create({
      data: {
        name: "Grocery",
        color: "lime",
        icon: "🛒",
        type: "grocery",
        isDefaultGrocery: true,
        sortOrder: 0,
      },
    })
  ).id;
  offDisplay = {
    kind: "device",
    deviceId: "display-1",
    permissions: { editEvents: true, editLists: false },
  };
  elevated = {
    kind: "device-elevated",
    deviceId: "display-1",
    memberId: seed.ids.adult,
    role: "adult",
  };
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

const newList = (body: unknown, principal: Principal | undefined) =>
  call(CREATE_LIST, "POST", "/api/v1/lists", { principal, body });
const addItem = (listId: string, body: unknown, principal: Principal | undefined) =>
  call(ADD_ITEM, "POST", `/api/v1/lists/${listId}/items`, {
    principal,
    body,
    params: { id: listId },
  });
const patchItem = (listId: string, itemId: string, body: unknown, principal: Principal) =>
  call(PATCH_ITEM, "PATCH", `/api/v1/lists/${listId}/items/${itemId}`, {
    principal,
    body,
    params: { id: listId, itemId },
  });
const deleteList = (listId: string, principal: Principal) =>
  call(DELETE_LIST, "DELETE", `/api/v1/lists/${listId}`, { principal, params: { id: listId } });
const patchList = (listId: string, body: unknown, principal: Principal) =>
  call(PATCH_LIST, "PATCH", `/api/v1/lists/${listId}`, { principal, body, params: { id: listId } });

const TRIP = { name: "Trip", color: "teal", icon: "🧳", type: "generic" } as const;

describe("who may write lists", () => {
  it("answers 401 without credentials and 403 for the contributor", async () => {
    expect((await newList(TRIP, undefined)).status).toBe(401);
    expect((await addItem(groceryId, { text: "Milk" }, undefined)).status).toBe(401);
    expect((await newList(TRIP, seed.contributor)).status).toBe(403);
    expect((await addItem(groceryId, { text: "Milk" }, seed.contributor)).status).toBe(403);
  });

  it("MEM-1: asks a display for a PIN while editLists is off, and lets it write while on", async () => {
    const refused = await addItem(groceryId, { text: "Milk" }, offDisplay);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: "pin_required" });
    expect((await addItem(groceryId, { text: "Milk" }, seed.display)).status).toBe(201);
  });

  it("MEM-1: lets a child create a list and add and check items, but not recategorise or delete a list", async () => {
    const created = await newList(TRIP, seed.child);
    expect(created.status).toBe(201);
    const list = listSchema.parse(await created.json());
    const item = listItemSchema.parse(
      await (await addItem(list.id, { text: "Tent" }, seed.child)).json(),
    );
    expect((await patchItem(list.id, item.id, { checked: true }, seed.child)).status).toBe(200);
    const recategorised = await patchItem(list.id, item.id, { category: "household" }, seed.child);
    expect(recategorised.status).toBe(403);
    expect(await recategorised.json()).toMatchObject({ code: "forbidden" });
    expect((await deleteList(list.id, seed.child)).status).toBe(403);
    const onDisplay = await deleteList(list.id, seed.display);
    expect(await onDisplay.json()).toMatchObject({ code: "pin_required" });
    // An adult's PIN on the display allows it.
    expect((await deleteList(list.id, elevated)).status).toBe(204);
  });
});

describe("list writes", () => {
  it("LST-1: keeps the default Grocery list, a grocery list", async () => {
    const deleted = await deleteList(groceryId, seed.admin);
    expect(deleted.status).toBe(422);
    expect(await deleted.json()).toMatchObject({ code: "default_list" });
    const retyped = await patchList(groceryId, { type: "todo" }, seed.admin);
    expect(retyped.status).toBe(422);
    expect(await retyped.json()).toMatchObject({ code: "default_list" });
  });

  it("refuses a bad body with 400", async () => {
    expect((await newList({ ...TRIP, icon: "x" }, seed.adult)).status).toBe(400);
    expect((await addItem(groceryId, { text: "" }, seed.adult)).status).toBe(400);
    expect((await addItem(groceryId, { text: "Milk", quantity: 0 }, seed.adult)).status).toBe(400);
  });

  it("LST-1: appends new lists, moves one to the position asked, and answers 404 once it is deleted", async () => {
    const a = listSchema.parse(await (await newList({ ...TRIP, name: "A" }, seed.adult)).json());
    const b = listSchema.parse(await (await newList({ ...TRIP, name: "B" }, seed.adult)).json());
    expect(b.sortOrder).toBeGreaterThan(a.sortOrder);
    const moved = listSchema.parse(
      await (await patchList(b.id, { sortOrder: 0 }, seed.adult)).json(),
    );
    expect(moved.sortOrder).toBe(0);
    expect((await deleteList(a.id, seed.adult)).status).toBe(204);
    expect((await patchList(a.id, { name: "Again" }, seed.adult)).status).toBe(404);
    expect((await addItem(a.id, { text: "Late" }, seed.adult)).status).toBe(404);
    expect((await deleteList(a.id, seed.adult)).status).toBe(404);
  });

  it("LST-7: answers a replayed create with 200 and the same list, and 409 for a deleted list's id", async () => {
    const id = "019a1000-0000-7000-8000-000000000001";
    expect((await newList({ ...TRIP, id }, seed.adult)).status).toBe(201);
    const again = await newList({ ...TRIP, id, name: "Different" }, seed.adult);
    expect(again.status).toBe(200);
    expect(listSchema.parse(await again.json()).name).toBe("Trip");
    expect((await deleteList(id, seed.adult)).status).toBe(204);
    const gone = await newList({ ...TRIP, id }, seed.adult);
    expect(gone.status).toBe(409);
    expect(await gone.json()).toMatchObject({ code: "exists" });
  });
});

describe("item writes", () => {
  it("LST-7: answers a replayed add with 200 and the same item, and 409 for its id on another list", async () => {
    const id = "019a1000-0000-7000-8000-000000000002";
    const first = await addItem(groceryId, { id, text: "Eggs", quantity: 12 }, seed.adult);
    expect(first.status).toBe(201);
    const again = await addItem(groceryId, { id, text: "Eggs", quantity: 12 }, seed.adult);
    expect(again.status).toBe(200);
    expect(listItemSchema.parse(await again.json()).id).toBe(id);
    const trip = listSchema.parse(await (await newList(TRIP, seed.adult)).json());
    const elsewhere = await addItem(trip.id, { id, text: "Eggs" }, seed.adult);
    expect(elsewhere.status).toBe(409);
    expect(await elsewhere.json()).toMatchObject({ code: "exists" });
    expect(await getDb().listItem.count({ where: { id } })).toBe(1);
  });

  it("LST-3: puts new items at the top, and sets, keeps, and clears the checked time", async () => {
    const list = listSchema.parse(await (await newList(TRIP, seed.adult)).json());
    const lower = listItemSchema.parse(
      await (await addItem(list.id, { text: "Rope" }, seed.adult)).json(),
    );
    const upper = listItemSchema.parse(
      await (await addItem(list.id, { text: "Map" }, seed.adult)).json(),
    );
    expect(upper.sortOrder).toBeLessThan(lower.sortOrder);

    const checked = listItemSchema.parse(
      await (await patchItem(list.id, upper.id, { checked: true }, seed.adult)).json(),
    );
    expect(checked.checkedAt).not.toBeNull();
    // A replayed check keeps the item checked, at its first checked time: the value is set, not toggled.
    const replayed = listItemSchema.parse(
      await (await patchItem(list.id, upper.id, { checked: true }, seed.adult)).json(),
    );
    expect(replayed.checked).toBe(true);
    expect(replayed.checkedAt?.equals(checked.checkedAt ?? replayed.checkedAt)).toBe(true);
    const unchecked = listItemSchema.parse(
      await (await patchItem(list.id, upper.id, { checked: false }, seed.adult)).json(),
    );
    expect(unchecked).toMatchObject({ checked: false, checkedAt: null });
  });

  it("answers 404 for an item on another list, 422 for an unknown assignee, and lets an adult recategorise", async () => {
    const list = listSchema.parse(await (await newList(TRIP, seed.adult)).json());
    const item = listItemSchema.parse(
      await (await addItem(list.id, { text: "Stove" }, seed.adult)).json(),
    );
    expect((await patchItem(groceryId, item.id, { text: "x" }, seed.adult)).status).toBe(404);
    const unknown = await patchItem(
      list.id,
      item.id,
      { assigneeIds: ["0190f3a0-0000-7000-8000-000000000000"] },
      seed.adult,
    );
    expect(unknown.status).toBe(422);
    expect(await unknown.json()).toMatchObject({ code: "unknown_member" });
    const filed = listItemSchema.parse(
      await (
        await patchItem(
          list.id,
          item.id,
          { category: "household", assigneeIds: [seed.ids.child] },
          seed.adult,
        )
      ).json(),
    );
    expect(filed).toMatchObject({ category: "household", assigneeIds: [seed.ids.child] });
  });

  it("publishes a notice per write, and audits list changes but not item ones", async () => {
    const list = listSchema.parse(await (await newList(TRIP, seed.adult)).json());
    const item = listItemSchema.parse(
      await (await addItem(list.id, { text: "Lamp" }, seed.adult)).json(),
    );
    // Notices arrive asynchronously, after earlier tests' too, so each is looked for by entity and id.
    const noticeFor = async (entity: string, id: string) => {
      await vi.waitFor(() => {
        expect(
          seed.notices.some(
            (notice) => notice.entities.includes(entity as never) && notice.ids?.includes(id),
          ),
        ).toBe(true);
      });
    };
    await noticeFor("list", list.id);
    await noticeFor("list_item", item.id);
    const audit = await getDb().auditLog.findMany({ where: { entityId: list.id } });
    expect(audit.map((row) => row.action)).toEqual(["list.create"]);
    expect(await getDb().auditLog.count({ where: { entity: "list_item" } })).toBe(0);
  });
});

describe("aisles", () => {
  it("LST-2: a grocery item is categorised on add; a to-do item isn't", async () => {
    const milk = listItemSchema.parse(
      await (await addItem(groceryId, { text: "2% milk" }, seed.adult)).json(),
    );
    expect(milk.category).toBe("dairy_eggs");
    const jobs = listSchema.parse(
      await (
        await newList({ name: "Jobs", color: "sky", icon: "✅", type: "todo" }, seed.adult)
      ).json(),
    );
    const job = listItemSchema.parse(
      await (await addItem(jobs.id, { text: "Buy milk" }, seed.adult)).json(),
    );
    expect(job.category).toBeNull();
  });

  it("LST-2, LST-10: recategorising moves the item's product, and so the next item of it", async () => {
    const first = listItemSchema.parse(
      await (await addItem(groceryId, { text: "Birthday candles" }, seed.adult)).json(),
    );
    expect(first.category).toBeNull();
    await patchItem(groceryId, first.id, { category: "household" }, seed.adult);
    const next = listItemSchema.parse(
      await (await addItem(groceryId, { text: "birthday candle" }, seed.child)).json(),
    );
    expect(next.category).toBe("household");
    expect(next.product?.id).toBe(first.product?.id);
    expect(
      await getDb().product.findUniqueOrThrow({ where: { id: first.product?.id ?? "" } }),
    ).toMatchObject({ category: "household" });
  });
});
