// todos.int.test.ts: a to-do's due day, time, and note through the item routes.

// Set and read back, kept by a replayed create, cleared by null (the day taking its time with it), and refused on a
// grocery list and for a time without a day.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { listItemSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { PATCH as PATCH_ITEM } from "./[id]/items/[itemId]/route";
import { POST as ADD_ITEM } from "./[id]/items/route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
let todoId: string;
let groceryId: string;

beforeAll(async () => {
  seed = await seedCalendar();
  const db = getDb();
  todoId = (
    await db.list.create({
      data: { name: "Jobs", color: "teal", icon: "✅", type: "todo", sortOrder: 1 },
    })
  ).id;
  groceryId = (
    await db.list.create({
      data: { name: "Grocery", color: "lime", icon: "🛒", type: "grocery", sortOrder: 0 },
    })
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
 * The item a response carries, with its due fields as text.
 *
 * @param response - A create's or a patch's.
 * @returns The day, the time, and the note.
 */
async function dueOf(response: Response): Promise<[string | null, string | null, string | null]> {
  const item = listItemSchema.parse(await response.json());
  return [item.dueDate?.toString() ?? null, item.dueTime, item.note];
}

describe("LST-8: a to-do's due day, time, and note", () => {
  it("sets them on a to-do and reads them back, and a replayed create keeps them", async () => {
    const body = {
      id: "0190f3a0-0000-7000-8000-00000000c001",
      text: "Call the plumber",
      dueDate: "2031-10-24",
      dueTime: "18:30",
      note: "  Ask about the boiler too ",
    };
    const created = await addItem(todoId, body);
    expect(created.status).toBe(201);
    expect(await dueOf(created)).toEqual(["2031-10-24", "18:30", "Ask about the boiler too"]);
    const replayed = await addItem(todoId, body);
    expect(replayed.status).toBe(200);
    expect(await dueOf(replayed)).toEqual(["2031-10-24", "18:30", "Ask about the boiler too"]);
  });

  it("clears a note with an empty one, and a day with null, which takes its time with it", async () => {
    const created = await addItem(todoId, {
      text: "Book the vet",
      dueDate: "2031-10-27",
      dueTime: "09:00",
      note: "Rex",
    });
    const { id } = listItemSchema.parse(await created.json());
    expect(await dueOf(await patchItem(todoId, id, { note: "" }))).toEqual([
      "2031-10-27",
      "09:00",
      null,
    ]);
    expect(await dueOf(await patchItem(todoId, id, { dueDate: null }))).toEqual([null, null, null]);
  });

  it("refuses them on a grocery list, a time without a day, and a time that isn't one", async () => {
    const onGrocery = await addItem(groceryId, { text: "Milk", dueDate: "2031-10-24" });
    expect(onGrocery.status).toBe(422);
    expect(((await onGrocery.json()) as { code: string }).code).toBe("not_a_todo");

    const timeAlone = await addItem(todoId, { text: "Later", dueTime: "09:00" });
    expect(timeAlone.status).toBe(422);
    expect(((await timeAlone.json()) as { code: string }).code).toBe("time_without_date");
    const undated = listItemSchema.parse(await (await addItem(todoId, { text: "Someday" })).json());
    const patched = await patchItem(todoId, undated.id, { dueTime: "09:00" });
    expect(patched.status).toBe(422);
    expect(((await patched.json()) as { code: string }).code).toBe("time_without_date");

    expect(
      (await addItem(todoId, { text: "Late", dueDate: "2031-10-24", dueTime: "25:00" })).status,
    ).toBe(400);
  });
});
