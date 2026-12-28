// checked-by.int.test.ts: who checked a to-do, through the item routes: the signed-in member by default, a display's
// to-do's one person, a check naming someone or nobody, the refusals, and the star the checker gets.

// A check names its checker only with `checked: true`, only on a to-do, and only an active member; an uncheck clears
// it, and a replayed check keeps the first. The checker's star follows the check: given, moved, or taken back.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { listItemSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { PATCH as PATCH_ITEM } from "./[id]/items/[itemId]/route";
import { POST as ADD_ITEM } from "./[id]/items/route";
import { PATCH as PATCH_LIST } from "./[id]/route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
let todoId: string;
let groceryId: string;
/** A display allowed to write lists without a PIN. */
const display: Principal = {
  kind: "device",
  deviceId: "0190f3a0-0000-7000-8000-0000000000d2",
  permissions: { editEvents: true, editLists: true },
};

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

/**
 * Adds an item as the adult.
 *
 * @param listId - The list.
 * @param body - The item.
 * @returns Its id.
 */
async function add(listId: string, body: object): Promise<string> {
  const response = await call(ADD_ITEM, "POST", `/api/v1/lists/${listId}/items`, {
    principal: seed.adult,
    body,
    params: { id: listId },
  });
  return listItemSchema.parse(await response.json()).id;
}

/**
 * Changes an item.
 *
 * @param listId - The list.
 * @param itemId - The item.
 * @param body - The change.
 * @param principal - Who changes it; the adult by default.
 * @returns The response.
 */
const patch = (listId: string, itemId: string, body: object, principal: Principal = seed.adult) =>
  call(PATCH_ITEM, "PATCH", `/api/v1/lists/${listId}/items/${itemId}`, {
    principal,
    body,
    params: { id: listId, itemId },
  });

/**
 * Who a response's item says checked it.
 *
 * @param response - A patch's.
 * @returns The checker, or null.
 */
async function checkerOf(response: Response): Promise<string | null | undefined> {
  expect(response.status).toBe(200);
  return listItemSchema.parse(await response.json()).checkedBy;
}

describe("LST-8: who checked a to-do", () => {
  it("records the signed-in member, keeps them through a replay, and clears them on an uncheck", async () => {
    const id = await add(todoId, { text: "Call the plumber" });
    expect(await checkerOf(await patch(todoId, id, { checked: true }))).toBe(seed.ids.adult);
    // Checked again by someone else without naming anyone: a replay, which keeps the first checker.
    expect(await checkerOf(await patch(todoId, id, { checked: true }, seed.admin))).toBe(
      seed.ids.adult,
    );
    expect(await checkerOf(await patch(todoId, id, { checked: false }))).toBeNull();
  });

  // A display has no signed-in member, and whoever unlocked it with a PIN didn't necessarily do the to-do.
  it("records a display's to-do's one person, and nobody for a to-do for two or for no one", async () => {
    const one = await add(todoId, { text: "Feed the fish", assigneeIds: [seed.ids.child] });
    expect(await checkerOf(await patch(todoId, one, { checked: true }, display))).toBe(
      seed.ids.child,
    );
    const two = await add(todoId, {
      text: "Wash the car",
      assigneeIds: [seed.ids.child, seed.ids.adult],
    });
    expect(await checkerOf(await patch(todoId, two, { checked: true }, display))).toBeNull();
    const none = await add(todoId, { text: "Water the plants" });
    expect(await checkerOf(await patch(todoId, none, { checked: true }, display))).toBeNull();
  });

  it("records who a check names, or nobody, and lets a check of a checked to-do change it", async () => {
    const id = await add(todoId, { text: "Book the dentist" });
    expect(
      await checkerOf(await patch(todoId, id, { checked: true, checkedBy: seed.ids.child })),
    ).toBe(seed.ids.child);
    expect(
      await checkerOf(await patch(todoId, id, { checked: true, checkedBy: seed.ids.admin })),
    ).toBe(seed.ids.admin);
    expect(await checkerOf(await patch(todoId, id, { checked: true, checkedBy: null }))).toBeNull();
  });

  it("refuses a checker without a check, on a grocery item, and who isn't an active member", async () => {
    const id = await add(todoId, { text: "Return the library books" });
    const codeOf = async (response: Response) => {
      expect(response.status).toBe(422);
      return ((await response.json()) as { code?: string }).code;
    };
    expect(await codeOf(await patch(todoId, id, { checkedBy: seed.ids.child }))).toBe(
      "checked_by_without_check",
    );
    expect(
      await codeOf(await patch(todoId, id, { checked: false, checkedBy: seed.ids.child })),
    ).toBe("checked_by_without_check");
    const milk = await add(groceryId, { text: "Milk" });
    expect(
      await codeOf(await patch(groceryId, milk, { checked: true, checkedBy: seed.ids.child })),
    ).toBe("not_a_todo");
    // A grocery item checked without one records nobody: only to-dos have a checker.
    expect(await checkerOf(await patch(groceryId, milk, { checked: true }))).toBeNull();
    await getDb().member.update({ where: { id: seed.ids.contributor }, data: { active: false } });
    expect(
      await codeOf(await patch(todoId, id, { checked: true, checkedBy: seed.ids.contributor })),
    ).toBe("unknown_member");
  });
});

/**
 * What a to-do has given each member so far: the sums of the ledger's entries for it.
 *
 * @param itemId - The to-do.
 * @returns Each member's stars from it, leaving out those back at zero.
 */
async function starsFrom(itemId: string): Promise<Record<string, number>> {
  const sums = await getDb().pointEntry.groupBy({
    by: ["memberId"],
    where: { refType: "todo", refId: itemId },
    _sum: { delta: true },
  });
  return Object.fromEntries(
    sums
      .map((sum) => [sum.memberId, sum._sum.delta ?? 0] as const)
      .filter(([, stars]) => stars !== 0),
  );
}

describe("RWD-1: a to-do's star", () => {
  it("gives the checker one star, once however often the check is sent, and takes it back on an uncheck", async () => {
    const id = await add(todoId, { text: "Sort the recycling" });
    expect((await patch(todoId, id, { checked: true }, seed.child)).status).toBe(200);
    // A replay, as the offline queue sends: the star isn't given twice.
    expect((await patch(todoId, id, { checked: true }, seed.child)).status).toBe(200);
    expect(await starsFrom(id)).toEqual({ [seed.ids.child]: 1 });
    const [entry] = await getDb().pointEntry.findMany({ where: { refType: "todo", refId: id } });
    expect(entry).toMatchObject({ reason: "todo", delta: 1, note: "Sort the recycling" });
    expect((await patch(todoId, id, { checked: false }, seed.child)).status).toBe(200);
    expect(await starsFrom(id)).toEqual({});
    const reversal = await getDb().pointEntry.findFirst({
      where: { refType: "todo", refId: id, delta: -1 },
    });
    expect(reversal?.reason).toBe("reversal");
  });

  // Done by… on a done to-do names someone else: the star moves rather than a second one being given.
  it("moves the star when a check names someone else, and gives none for nobody", async () => {
    const id = await add(todoId, { text: "Hang the washing" });
    expect((await patch(todoId, id, { checked: true })).status).toBe(200);
    expect(await starsFrom(id)).toEqual({ [seed.ids.adult]: 1 });
    expect((await patch(todoId, id, { checked: true, checkedBy: seed.ids.child })).status).toBe(
      200,
    );
    expect(await starsFrom(id)).toEqual({ [seed.ids.child]: 1 });
    expect((await patch(todoId, id, { checked: true, checkedBy: null })).status).toBe(200);
    expect(await starsFrom(id)).toEqual({});
  });

  // A child's Done by… could take a sibling's star or give one away, and an uncheck took one back; a star moves only
  // for whoever may complete that member's things, and a child only for themselves (#1353).
  it("refuses a child moving another member's star, but lets them check and uncheck their own", async () => {
    const id = await add(todoId, { text: "Feed the fish" });
    expect((await patch(todoId, id, { checked: true }, seed.child)).status).toBe(200);
    expect(await starsFrom(id)).toEqual({ [seed.ids.child]: 1 });
    const toSibling = await patch(
      todoId,
      id,
      { checked: true, checkedBy: seed.ids.adult },
      seed.child,
    );
    expect(toSibling.status).toBe(403);
    expect(await starsFrom(id)).toEqual({ [seed.ids.child]: 1 });

    const adults = await add(todoId, { text: "Book the dentist" });
    expect((await patch(todoId, adults, { checked: true })).status).toBe(200);
    const taking = await patch(
      todoId,
      adults,
      { checked: true, checkedBy: seed.ids.child },
      seed.child,
    );
    expect(taking.status).toBe(403);
    expect((await patch(todoId, adults, { checked: false }, seed.child)).status).toBe(403);
    expect(await starsFrom(adults)).toEqual({ [seed.ids.adult]: 1 });

    expect((await patch(todoId, id, { checked: false }, seed.child)).status).toBe(200);
    expect(await starsFrom(id)).toEqual({});
  });

  // The check above keyed on the stored checker, which an uncheck while the list was another type cleared without a
  // check, leaving the star: a child then retyped the list back and checked the to-do to take a sibling's star (#1761).
  it("refuses a child taking a star whose checker was cleared while the list had another type", async () => {
    const id = await add(todoId, { text: "Water the plants" });
    expect((await patch(todoId, id, { checked: true })).status).toBe(200);
    expect(await starsFrom(id)).toEqual({ [seed.ids.adult]: 1 });
    const retype = (type: string) =>
      call(PATCH_LIST, "PATCH", `/api/v1/lists/${todoId}`, {
        principal: seed.child,
        params: { id: todoId },
        body: { type },
      });
    try {
      expect((await retype("generic")).status).toBe(200);
      expect((await patch(todoId, id, { checked: false }, seed.child)).status).toBe(200);
      expect((await retype("todo")).status).toBe(200);
      expect((await patch(todoId, id, { checked: true }, seed.child)).status).toBe(403);
      expect(await starsFrom(id)).toEqual({ [seed.ids.adult]: 1 });
    } finally {
      await getDb().list.update({ where: { id: todoId }, data: { type: "todo" } });
    }
    // An adult may still give it to whoever did it, the child included, and the ledger moves it once.
    expect((await patch(todoId, id, { checked: true, checkedBy: seed.ids.child })).status).toBe(
      200,
    );
    expect(await starsFrom(id)).toEqual({ [seed.ids.child]: 1 });
  });

  // The same gap by the other road: an uncheck while points were off cleared the checker and kept the star.
  it("refuses a child taking a star whose checker was cleared while points were off", async () => {
    const id = await add(todoId, { text: "Wipe the table" });
    expect((await patch(todoId, id, { checked: true })).status).toBe(200);
    const db = getDb();
    const household = await db.household.findFirstOrThrow();
    const settings = household.settings as object;
    await db.household.update({
      where: { id: household.id },
      data: { settings: { ...settings, points: false } },
    });
    try {
      expect((await patch(todoId, id, { checked: false }, seed.child)).status).toBe(200);
    } finally {
      await db.household.update({ where: { id: household.id }, data: { settings } });
    }
    expect((await patch(todoId, id, { checked: true }, seed.child)).status).toBe(403);
    expect(await starsFrom(id)).toEqual({ [seed.ids.adult]: 1 });
  });

  it("gives nothing for a grocery item, or while points are off", async () => {
    const bread = await add(groceryId, { text: "Bread" });
    expect((await patch(groceryId, bread, { checked: true })).status).toBe(200);
    expect(await starsFrom(bread)).toEqual({});
    const db = getDb();
    const household = await db.household.findFirstOrThrow();
    const settings = household.settings as object;
    await db.household.update({
      where: { id: household.id },
      data: { settings: { ...settings, points: false } },
    });
    try {
      const id = await add(todoId, { text: "Empty the dehumidifier" });
      expect((await patch(todoId, id, { checked: true })).status).toBe(200);
      expect(await starsFrom(id)).toEqual({});
    } finally {
      await db.household.update({ where: { id: household.id }, data: { settings } });
    }
  });
});
