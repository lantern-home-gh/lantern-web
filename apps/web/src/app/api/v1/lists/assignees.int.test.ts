// assignees.int.test.ts: who a list item is for, through the item routes and the board: several people on a to-do, at
// most one elsewhere, and only active members but the contributor, though a deactivated one already on a to-do stays.

// The one-person `assigneeId` stays on the wire beside `assigneeIds` while a browser may still run a bundle from
// before #619, as the first of them and as a shorthand on writes; these tests check both.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { listItemSchema, listsResponseSchema, type ListItem } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { PATCH as PATCH_ITEM } from "./[id]/items/[itemId]/route";
import { POST as ADD_ITEM } from "./[id]/items/route";
import { GET as BOARD } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
let todoId: string;
let groceryId: string;
let genericId: string;

beforeAll(async () => {
  seed = await seedCalendar();
  const db = getDb();
  const list = async (name: string, type: "todo" | "grocery" | "generic", sortOrder: number) =>
    (await db.list.create({ data: { name, color: "teal", icon: "📝", type, sortOrder } })).id;
  todoId = await list("Jobs", "todo", 0);
  groceryId = await list("Grocery", "grocery", 1);
  genericId = await list("Trip", "generic", 2);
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
 * The item a successful write answers with.
 *
 * @param response - A create's or a patch's.
 * @returns The item.
 */
async function itemOf(response: Response): Promise<ListItem> {
  expect(response.status).toBeLessThan(300);
  return listItemSchema.parse(await response.json());
}

/**
 * A refused write's problem code.
 *
 * @param response - The response.
 * @returns Its status and code.
 */
async function refusal(response: Response): Promise<[number, string]> {
  return [response.status, ((await response.json()) as { code: string }).code];
}

/**
 * An item as the board reads it.
 *
 * @param itemId - The item.
 * @returns Its people, both ways.
 */
async function onBoard(itemId: string): Promise<Pick<ListItem, "assigneeIds" | "assigneeId">> {
  const board = listsResponseSchema.parse(
    await (await call(BOARD, "GET", "/api/v1/lists", { principal: seed.display })).json(),
  );
  const item = board.flatMap((list) => list.items).find((row) => row.id === itemId);
  return { assigneeIds: item?.assigneeIds ?? [], assigneeId: item?.assigneeId ?? null };
}

describe("LST-8: a to-do for several people", () => {
  it("writes several people and reads them back, in id order, on the board too", async () => {
    const people = [seed.ids.child, seed.ids.admin, seed.ids.adult];
    const sorted = [...people].sort();
    const created = await itemOf(
      await addItem(todoId, { text: "Plan the party", assigneeIds: [...people, seed.ids.child] }),
    );
    expect(created).toMatchObject({ assigneeIds: sorted, assigneeId: sorted[0] });
    expect(await onBoard(created.id)).toEqual({ assigneeIds: sorted, assigneeId: sorted[0] });

    // A patch replaces them as a whole; an empty list is no one.
    const two = [seed.ids.child, seed.ids.adult].sort();
    expect(await itemOf(await patchItem(todoId, created.id, { assigneeIds: two }))).toMatchObject({
      assigneeIds: two,
    });
    expect(await onBoard(created.id)).toEqual({ assigneeIds: two, assigneeId: two[0] });
    // A patch that leaves them out keeps them.
    expect(
      await itemOf(await patchItem(todoId, created.id, { text: "Plan Kit's party" })),
    ).toMatchObject({ assigneeIds: two });
    expect(await itemOf(await patchItem(todoId, created.id, { assigneeIds: [] }))).toMatchObject({
      assigneeIds: [],
      assigneeId: null,
    });
  });

  it("still takes one person as assigneeId, which assigneeIds overrides", async () => {
    const one = await itemOf(await addItem(todoId, { text: "Bins", assigneeId: seed.ids.child }));
    expect(one).toMatchObject({ assigneeIds: [seed.ids.child], assigneeId: seed.ids.child });
    expect(
      await itemOf(await patchItem(todoId, one.id, { assigneeId: seed.ids.adult })),
    ).toMatchObject({ assigneeIds: [seed.ids.adult] });
    expect(await itemOf(await patchItem(todoId, one.id, { assigneeId: null }))).toMatchObject({
      assigneeIds: [],
    });
    const both = await itemOf(
      await addItem(todoId, {
        text: "Gutters",
        assigneeId: seed.ids.child,
        assigneeIds: [seed.ids.admin],
      }),
    );
    expect(both.assigneeIds).toEqual([seed.ids.admin]);
  });

  it("refuses a second person on a grocery or a generic list's item, and takes one", async () => {
    const two = [seed.ids.child, seed.ids.adult];
    expect(await refusal(await addItem(groceryId, { text: "Milk", assigneeIds: two }))).toEqual([
      422,
      "one_assignee",
    ]);
    expect(await refusal(await addItem(genericId, { text: "Tent", assigneeIds: two }))).toEqual([
      422,
      "one_assignee",
    ]);
    const milk = await itemOf(
      await addItem(groceryId, { text: "Milk", assigneeIds: [seed.ids.adult] }),
    );
    expect(milk.assigneeIds).toEqual([seed.ids.adult]);
    expect(await refusal(await patchItem(groceryId, milk.id, { assigneeIds: two }))).toEqual([
      422,
      "one_assignee",
    ]);
    expect((await onBoard(milk.id)).assigneeIds).toEqual([seed.ids.adult]);
  });

  it("refuses someone who isn't a member, and a deactivated member not already on it", async () => {
    expect(
      await refusal(
        await addItem(todoId, {
          text: "Fish",
          assigneeIds: ["0190f3a0-0000-7000-8000-000000000000"],
        }),
      ),
    ).toEqual([422, "unknown_member"]);
    const db = getDb();
    const pat = await db.member.create({
      data: { name: "Pat", color: "rose", role: "adult", active: false },
    });
    expect(await refusal(await addItem(todoId, { text: "Fish", assigneeIds: [pat.id] }))).toEqual([
      422,
      "unknown_member",
    ]);
  });

  // The contributor's app is Photos alone, and chores already refused her; the pickers once offered her (#1405).
  it("refuses the contributor as a to-do's person, an item's person, and who did a to-do", async () => {
    const gran = seed.ids.contributor;
    expect(
      await refusal(await addItem(todoId, { text: "Visit", assigneeIds: [seed.ids.adult, gran] })),
    ).toEqual([422, "unknown_member"]);
    expect(await refusal(await addItem(groceryId, { text: "Tea", assigneeIds: [gran] }))).toEqual([
      422,
      "unknown_member",
    ]);
    const visit = await itemOf(await addItem(todoId, { text: "Visit", assigneeIds: [] }));
    expect(await refusal(await patchItem(todoId, visit.id, { assigneeIds: [gran] }))).toEqual([
      422,
      "unknown_member",
    ]);
    expect(
      await refusal(await patchItem(todoId, visit.id, { checked: true, checkedBy: gran })),
    ).toEqual([422, "unknown_member"]);
    expect((await onBoard(visit.id)).assigneeIds).toEqual([]);
  });

  // Members are deactivated, never deleted: their to-dos keep them, and changing such a to-do while keeping them
  // must not be refused, or a to-do of someone who left could never be given to anyone else as well.
  it("keeps a deactivated member's rows, read and through a change that keeps them", async () => {
    const db = getDb();
    const lee = await db.member.create({ data: { name: "Lee", color: "mint", role: "child" } });
    const fence = await itemOf(
      await addItem(todoId, { text: "Paint the fence", assigneeIds: [lee.id] }),
    );
    await db.member.update({ where: { id: lee.id }, data: { active: false } });
    expect((await onBoard(fence.id)).assigneeIds).toEqual([lee.id]);

    const both = [lee.id, seed.ids.child].sort();
    expect(await itemOf(await patchItem(todoId, fence.id, { assigneeIds: both }))).toMatchObject({
      assigneeIds: both,
    });
    // Once dropped, they're new again, and refused.
    await itemOf(await patchItem(todoId, fence.id, { assigneeIds: [seed.ids.child] }));
    expect(await refusal(await patchItem(todoId, fence.id, { assigneeIds: both }))).toEqual([
      422,
      "unknown_member",
    ]);
    expect(await db.listItemAssignee.count({ where: { memberId: lee.id } })).toBe(0);
  });
});
