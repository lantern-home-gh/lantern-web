// route.int.test.ts: /api/v1/stores: 401 without credentials; every role and a display read the stores; adults add,
// rename, and lay them out, while a child, a display without a PIN, and the contributor can't.

// A new store walks the default order; a layout saved comes back in order, with the categories left out after it and
// blank labels as none; deleting is soft, for those who may delete records, and frees the store's items to any store;
// and each write is announced and audited.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { AISLES, storeSchema, storesResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { DELETE, PATCH } from "./[id]/route";
import { GET, POST } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
const db = getDb();

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

const add = (body: unknown, principal = seed.adult) =>
  call(POST, "POST", "/api/v1/stores", { principal, body });
const patch = (id: string, body: unknown, principal = seed.adult) =>
  call(PATCH, "PATCH", `/api/v1/stores/${id}`, { principal, body, params: { id } });
const remove = (id: string, principal = seed.adult) =>
  call(DELETE, "DELETE", `/api/v1/stores/${id}`, { principal, params: { id } });
const stores = async () =>
  storesResponseSchema.parse(
    await (await call(GET, "GET", "/api/v1/stores", { principal: seed.display })).json(),
  );

describe("/api/v1/stores", () => {
  it("answers 401 without credentials, and shows every role but the contributor, and a display the stores", async () => {
    expect((await call(GET, "GET", "/api/v1/stores")).status).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/stores", { principal })).status).toBe(200);
    }
    // The contributor reads only what Photos needs (APP-5).
    expect((await call(GET, "GET", "/api/v1/stores", { principal: seed.contributor })).status).toBe(
      403,
    );
  });

  it("refuses a child, a display without a PIN, and the contributor", async () => {
    const body = { name: "Corner shop" };
    expect(await (await add(body, seed.child)).json()).toMatchObject({
      status: 403,
      code: "forbidden",
    });
    expect(await (await add(body, seed.display)).json()).toMatchObject({ code: "pin_required" });
    expect((await add(body, seed.contributor)).status).toBe(403);
    expect(await stores()).toEqual([]);
  });

  it("LST-9: adds a store walked in the default order, after the others", async () => {
    const first = await add({ name: "Fresh Market" });
    expect(first.status).toBe(201);
    const store = storeSchema.parse(await first.json());
    expect(store).toMatchObject({ name: "Fresh Market", sortOrder: 0 });
    expect(store.layout.map((entry) => entry.category)).toEqual([...AISLES]);
    expect(store.layout.every((entry) => entry.aisleLabel === null)).toBe(true);
    const second = storeSchema.parse(await (await add({ name: "Warehouse club" })).json());
    expect(second.sortOrder).toBe(1);
    expect((await stores()).map((entry) => entry.name)).toEqual(["Fresh Market", "Warehouse club"]);
  });

  // A store's layout is its whole order: what's sent comes first, in order, and the rest keep the default order.
  it("LST-9: renames a store and saves its layout in order, the rest after it and a blank label as none", async () => {
    const [store] = await stores();
    const changed = await patch(store?.id ?? "", {
      name: "The Fresh Market",
      layout: [
        { category: "dairy_eggs", aisleLabel: " Aisle 12 " },
        { category: "produce", aisleLabel: "" },
        { category: "bakery", aisleLabel: "Aisle 2" },
      ],
    });
    expect(changed.status).toBe(200);
    const saved = storeSchema.parse(await changed.json());
    expect(saved.name).toBe("The Fresh Market");
    expect(saved.layout.slice(0, 4)).toEqual([
      { category: "dairy_eggs", aisleLabel: "Aisle 12" },
      { category: "produce", aisleLabel: null },
      { category: "bakery", aisleLabel: "Aisle 2" },
      {
        category: AISLES.find((code) => !["dairy_eggs", "produce", "bakery"].includes(code)),
        aisleLabel: null,
      },
    ]);
    expect(saved.layout).toHaveLength(AISLES.length);
    expect((await stores())[0]?.layout).toEqual(saved.layout);
    // A category twice is refused.
    const twice = await patch(store?.id ?? "", {
      layout: [
        { category: "produce", aisleLabel: null },
        { category: "produce", aisleLabel: "Aisle 1" },
      ],
    });
    expect(twice.status).toBe(400);
    expect((await patch("0190f3a0-0000-7000-8000-000000000000", { name: "Nowhere" })).status).toBe(
      404,
    );
  });

  it("LST-9: deletes softly for those who may, freeing the store's items to any store, then answers 404", async () => {
    const [, store] = await stores();
    const id = store?.id ?? "";
    const list = await db.list.create({
      data: { name: "Grocery", color: "lime", type: "grocery", icon: "🛒", sortOrder: 0 },
    });
    await db.listItem.create({
      data: { listId: list.id, text: "Paper towels", sortOrder: 0, storeId: id },
    });
    expect((await remove(id, seed.child)).status).toBe(403);
    expect((await remove(id)).status).toBe(204);
    expect((await stores()).map((entry) => entry.name)).toEqual(["The Fresh Market"]);
    expect((await db.listItem.findFirstOrThrow({ where: { listId: list.id } })).storeId).toBeNull();
    expect((await db.store.findUniqueOrThrow({ where: { id } })).deletedAt).not.toBeNull();
    expect((await remove(id)).status).toBe(404);
  });

  // A layout is written as a delete and a fresh insert; two saves at once used to both insert, and the second hit the
  // (store, category) key as a 500 (#1372). The store's row lock makes them take turns.
  it("LST-9: saves several layouts of one store at once, the last to commit winning whole", async () => {
    const [store] = await stores();
    const id = store?.id ?? "";
    const layouts = AISLES.slice(0, 4).map((category, index) => [
      { category, aisleLabel: `Aisle ${String(index + 1)}` },
    ]);
    const answers = await Promise.all(layouts.map((layout) => patch(id, { layout })));
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 200]);
    const saved = (await stores())[0]?.layout ?? [];
    expect(saved).toHaveLength(AISLES.length);
    expect(new Set(saved.map((entry) => entry.category)).size).toBe(AISLES.length);
    // One save's layout, not a mix: its category first with its label, and no other labelled.
    expect(layouts.some((layout) => layout[0]?.category === saved[0]?.category)).toBe(true);
    expect(saved.filter((entry) => entry.aisleLabel !== null)).toEqual([saved[0]]);
  });

  it("announces and audits each write", async () => {
    await vi.waitFor(() => {
      expect(seed.notices.some((notice) => notice.entities.includes("store"))).toBe(true);
    });
    const actions = (
      await db.auditLog.findMany({
        where: { entity: "store" },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      })
    ).map((row) => row.action);
    expect(actions).toEqual([
      "store.create",
      "store.create",
      "store.update",
      "store.delete",
      ...Array<string>(4).fill("store.update"),
    ]);
  });
});
