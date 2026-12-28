// route.int.test.ts: /api/v1/meal-slots: 401 without credentials; every role and a display read the slots; adults add,
// rename, recolour, reorder, and hide them, while a child, a display without a PIN, and the contributor can't.

// The last shown slot stays shown; a default slot's name reverts to its kind's; and each write is announced and
// audited.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { DEFAULT_MEAL_SLOTS, getDb } from "@app/core";
import { mealSlotSchema, mealSlotsResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { PATCH } from "./[id]/route";
import { GET, POST } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
  await getDb().mealSlot.createMany({ data: DEFAULT_MEAL_SLOTS.map((slot) => ({ ...slot })) });
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

const slots = async () =>
  mealSlotsResponseSchema.parse(
    await (await call(GET, "GET", "/api/v1/meal-slots", { principal: seed.display })).json(),
  );
const patch = (id: string, body: unknown, principal = seed.adult) =>
  call(PATCH, "PATCH", `/api/v1/meal-slots/${id}`, { principal, body, params: { id } });

describe("/api/v1/meal-slots", () => {
  it("answers 401 without credentials, and shows every role but the contributor, and a display the slots", async () => {
    expect((await call(GET, "GET", "/api/v1/meal-slots")).status).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/meal-slots", { principal })).status).toBe(200);
    }
    // The contributor reads only what Photos needs (APP-5).
    expect(
      (await call(GET, "GET", "/api/v1/meal-slots", { principal: seed.contributor })).status,
    ).toBe(403);
    expect((await slots()).map((slot) => [slot.kind, slot.name])).toEqual([
      ["breakfast", null],
      ["lunch", null],
      ["dinner", null],
      ["snack", null],
    ]);
  });

  it("refuses a child, a display without a PIN, and the contributor", async () => {
    const body = { name: "Elevenses", color: "mint" };
    const child = await call(POST, "POST", "/api/v1/meal-slots", { principal: seed.child, body });
    expect(await child.json()).toMatchObject({ status: 403, code: "forbidden" });
    const display = await call(POST, "POST", "/api/v1/meal-slots", {
      principal: seed.display,
      body,
    });
    expect(await display.json()).toMatchObject({ code: "pin_required" });
    expect(
      (await call(POST, "POST", "/api/v1/meal-slots", { principal: seed.contributor, body }))
        .status,
    ).toBe(403);
  });

  it("MEAL-1: adds a slot last, renames, reverts, recolours, and reorders", async () => {
    const added = await call(POST, "POST", "/api/v1/meal-slots", {
      principal: seed.adult,
      body: { name: "Elevenses", color: "mint" },
    });
    expect(added.status).toBe(201);
    const elevenses = mealSlotSchema.parse(await added.json());
    expect(elevenses).toMatchObject({ kind: "other", name: "Elevenses", sortOrder: 4 });
    const [breakfast] = await slots();
    if (breakfast === undefined) throw new Error("Breakfast is there.");
    const renamed = mealSlotSchema.parse(
      await (await patch(breakfast.id, { name: "Brunch", color: "teal" })).json(),
    );
    expect(renamed).toMatchObject({ name: "Brunch", color: "teal" });
    const reverted = mealSlotSchema.parse(await (await patch(breakfast.id, { name: null })).json());
    expect(reverted.name).toBeNull();
    const cleared = await patch(elevenses.id, { name: null });
    expect(await cleared.json()).toMatchObject({ status: 422, code: "name_required" });
    await patch(elevenses.id, { sortOrder: 1 });
    expect((await slots()).map((slot) => slot.name ?? slot.kind)).toEqual([
      "breakfast",
      "Elevenses",
      "lunch",
      "dinner",
      "snack",
    ]);
  });

  it("MEAL-1: hides slots but keeps the last one shown", async () => {
    const all = await slots();
    for (const slot of all.slice(1)) {
      expect((await patch(slot.id, { visible: false })).status).toBe(200);
    }
    const last = all[0];
    if (last === undefined) throw new Error("A slot is there.");
    const refused = await patch(last.id, { visible: false });
    expect(await refused.json()).toMatchObject({ status: 422, code: "last_visible_slot" });
    expect((await patch(all[1]?.id ?? "", { visible: true })).status).toBe(200);
  });

  it("answers 404 for an unknown slot, and announces and audits each write", async () => {
    expect((await patch("0190f3a0-0000-7000-8000-000000000000", { name: "x" })).status).toBe(404);
    const [first] = await slots();
    await patch(first?.id ?? "", { color: "rose" });
    await vi.waitFor(() => {
      expect(seed.notices.some((notice) => notice.entities.includes("meal_slot"))).toBe(true);
    });
    expect(await getDb().auditLog.count({ where: { action: "meal_slot.update" } })).toBeGreaterThan(
      0,
    );
    expect(await getDb().auditLog.count({ where: { action: "meal_slot.create" } })).toBe(1);
  });
});
