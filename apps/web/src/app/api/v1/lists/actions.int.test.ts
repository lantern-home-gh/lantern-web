// actions.int.test.ts: moving, deleting, restoring, and clearing list items: who may; every move case; moves and adds
// at once keeping a total order; deletes that can be repeated; restores that put items back in place.

// Clears that skip an item unchecked in between; a deleted list; and the notices and audit rows.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, listBoard, type Principal } from "@app/core";
import { clearCheckedResponseSchema, listItemSchema, listSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { DELETE as DELETE_LIST } from "./[id]/route";
import { POST as CLEAR } from "./[id]/clear-checked/route";
import { POST as MOVE } from "./[id]/items/[itemId]/move/route";
import { DELETE as DELETE_ITEM, PATCH as PATCH_ITEM } from "./[id]/items/[itemId]/route";
import { POST as RESTORE } from "./[id]/items/restore/route";
import { POST as ADD_ITEM } from "./[id]/items/route";
import { POST as CREATE_LIST } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

/**
 * A new list with items added in order, so the first named is at the bottom and the last at the top.
 *
 * @param texts - The items, added in this order.
 * @returns The list's id and the items' ids by text.
 */
async function listWith(...texts: string[]) {
  const list = listSchema.parse(
    await (
      await call(CREATE_LIST, "POST", "/api/v1/lists", {
        principal: seed.adult,
        body: { name: "Trip", color: "teal", icon: "🧳", type: "generic" },
      })
    ).json(),
  );
  const ids: Record<string, string> = {};
  for (const text of texts) {
    const item = listItemSchema.parse(
      await (
        await call(ADD_ITEM, "POST", `/api/v1/lists/${list.id}/items`, {
          principal: seed.adult,
          body: { text },
          params: { id: list.id },
        })
      ).json(),
    );
    ids[text] = item.id;
  }
  return { listId: list.id, ids };
}

const move = (listId: string, itemId: string, body: unknown, principal: Principal = seed.adult) =>
  call(MOVE, "POST", `/api/v1/lists/${listId}/items/${itemId}/move`, {
    principal,
    body,
    params: { id: listId, itemId },
  });
const remove = (listId: string, itemId: string, principal: Principal = seed.adult) =>
  call(DELETE_ITEM, "DELETE", `/api/v1/lists/${listId}/items/${itemId}`, {
    principal,
    params: { id: listId, itemId },
  });
const restore = (listId: string, itemIds: string[]) =>
  call(RESTORE, "POST", `/api/v1/lists/${listId}/items/restore`, {
    principal: seed.adult,
    body: { itemIds },
    params: { id: listId },
  });
const clear = (listId: string, itemIds: string[]) =>
  call(CLEAR, "POST", `/api/v1/lists/${listId}/clear-checked`, {
    principal: seed.adult,
    body: { itemIds },
    params: { id: listId },
  });
const check = (listId: string, itemId: string, checked: boolean) =>
  call(PATCH_ITEM, "PATCH", `/api/v1/lists/${listId}/items/${itemId}`, {
    principal: seed.adult,
    body: { checked },
    params: { id: listId, itemId },
  });

/**
 * A list's items, as the board shows them.
 *
 * @param listId - The list.
 * @returns Their texts, in order.
 */
async function order(listId: string): Promise<string[]> {
  const board = await listBoard(getDb(), seed.display);
  return board.find((list) => list.id === listId)?.items.map((item) => item.text) ?? [];
}

describe("who may", () => {
  it("answers 401 without credentials, 403 for the contributor, and pin_required for a display without editLists; a child may", async () => {
    const { listId, ids } = await listWith("Tent", "Rope");
    const tent = ids.Tent ?? "";
    expect(
      (
        await call(MOVE, "POST", "/x", {
          body: { afterId: null },
          params: { id: listId, itemId: tent },
        })
      ).status,
    ).toBe(401);
    expect((await move(listId, tent, { afterId: null }, seed.contributor)).status).toBe(403);
    const display: Principal = {
      kind: "device",
      deviceId: "display-1",
      permissions: { editEvents: true, editLists: false },
    };
    const refused = await move(listId, tent, { afterId: null }, display);
    expect(await refused.json()).toMatchObject({ code: "pin_required" });
    expect((await move(listId, tent, { afterId: null }, seed.child)).status).toBe(200);
    expect((await remove(listId, tent, seed.child)).status).toBe(204);
  });
});

describe("moves", () => {
  it("LST-3: to the top, after an item, before one when that has gone, and nowhere when both have", async () => {
    const { listId, ids } = await listWith("D", "C", "B", "A");
    expect(await order(listId)).toEqual(["A", "B", "C", "D"]);
    await move(listId, ids.D ?? "", { afterId: null });
    expect(await order(listId)).toEqual(["D", "A", "B", "C"]);
    await move(listId, ids.D ?? "", { afterId: ids.B ?? "" });
    expect(await order(listId)).toEqual(["A", "B", "D", "C"]);
    await remove(listId, ids.B ?? "");
    await move(listId, ids.D ?? "", { afterId: ids.B ?? "", beforeId: ids.A ?? "" });
    expect(await order(listId)).toEqual(["D", "A", "C"]);
    await move(listId, ids.D ?? "", { afterId: ids.B ?? "", beforeId: null });
    expect(await order(listId)).toEqual(["A", "C", "D"]);
    const stayed = await move(listId, ids.D ?? "", {
      afterId: ids.B ?? "",
      beforeId: "0190f3a0-0000-7000-8000-000000000000",
    });
    expect(stayed.status).toBe(200);
    expect(await order(listId)).toEqual(["A", "C", "D"]);
  });

  it("LST-3: renumbers the list when moves have split one gap too fine", async () => {
    const { listId, ids } = await listWith("C", "B", "A");
    // Moving the bottom item between the top two, again and again, halves that gap each time.
    for (let n = 0; n < 60; n += 1) {
      const [, , last] = await order(listId);
      const [first] = await order(listId);
      const itemId = Object.entries(ids).find(([text]) => text === last)?.[1] ?? "";
      await move(listId, itemId, { afterId: ids[first ?? ""] ?? "" });
    }
    const items =
      (await listBoard(getDb(), seed.display)).find((list) => list.id === listId)?.items ?? [];
    expect(new Set(items.map((item) => item.sortOrder)).size).toBe(3);
  });

  it("LST-5: 50 alternating concurrent moves and adds leave a total order", async () => {
    const { listId, ids } = await listWith("Z", "Y", "X");
    const writes = Array.from({ length: 50 }, (_, n) =>
      n % 2 === 0
        ? move(listId, [ids.X, ids.Y, ids.Z][n % 3] ?? "", {
            afterId: n % 4 === 0 ? null : (ids.Y ?? ""),
          })
        : call(ADD_ITEM, "POST", `/api/v1/lists/${listId}/items`, {
            principal: seed.child,
            body: { text: `Item ${String(n)}` },
            params: { id: listId },
          }),
    );
    const statuses = (await Promise.all(writes)).map((response) => response.status);
    expect(statuses.every((status) => status === 200 || status === 201)).toBe(true);
    const items =
      (await listBoard(getDb(), seed.display)).find((list) => list.id === listId)?.items ?? [];
    expect(items).toHaveLength(28);
    expect(new Set(items.map((item) => item.sortOrder)).size).toBe(28);
  }, 60_000);
});

describe("deletes, restores, and clears", () => {
  it("LST-3: answers 204 to a second delete, and a restore puts the item back in its place", async () => {
    const { listId, ids } = await listWith("C", "B", "A");
    expect((await remove(listId, ids.B ?? "")).status).toBe(204);
    expect((await remove(listId, ids.B ?? "")).status).toBe(204);
    expect(await order(listId)).toEqual(["A", "C"]);
    expect((await restore(listId, [ids.B ?? ""])).status).toBe(204);
    expect(await order(listId)).toEqual(["A", "B", "C"]);
    expect((await restore(listId, [ids.B ?? ""])).status).toBe(204);
    expect(await order(listId)).toEqual(["A", "B", "C"]);
  });

  it("LST-3: clears only what is still checked, and the clear can be undone", async () => {
    const { listId, ids } = await listWith("C", "B", "A");
    await check(listId, ids.A ?? "", true);
    await check(listId, ids.B ?? "", true);
    // Someone unchecks B before the clear arrives; it stays.
    await check(listId, ids.B ?? "", false);
    const cleared = clearCheckedResponseSchema.parse(
      await (await clear(listId, [ids.A ?? "", ids.B ?? ""])).json(),
    );
    expect(cleared.clearedIds).toEqual([ids.A]);
    expect(await order(listId)).toEqual(["B", "C"]);
    await restore(listId, cleared.clearedIds);
    expect(await order(listId)).toEqual(["B", "C", "A"]);
  });

  it("answers 404 for every action on a deleted list", async () => {
    const { listId, ids } = await listWith("A");
    await call(DELETE_LIST, "DELETE", `/api/v1/lists/${listId}`, {
      principal: seed.adult,
      params: { id: listId },
    });
    const itemId = ids.A ?? "";
    expect((await move(listId, itemId, { afterId: null })).status).toBe(404);
    expect((await remove(listId, itemId)).status).toBe(404);
    expect((await restore(listId, [itemId])).status).toBe(404);
    expect((await clear(listId, [itemId])).status).toBe(404);
  });

  it("publishes a notice per action with its ids, and audits deletes, restores, and clears", async () => {
    const { listId, ids } = await listWith("B", "A");
    const itemId = ids.A ?? "";
    await move(listId, itemId, { afterId: ids.B ?? "" });
    await remove(listId, itemId);
    await restore(listId, [itemId]);
    await check(listId, itemId, true);
    await clear(listId, [itemId]);
    await vi.waitFor(() => {
      const mine = seed.notices.filter((notice) => notice.ids?.includes(itemId));
      expect(mine.length).toBeGreaterThanOrEqual(5);
      expect(mine.every((notice) => notice.entities.includes("list_item"))).toBe(true);
    });
    const audit = await getDb().auditLog.findMany({
      where: { OR: [{ entityId: itemId }, { entityId: listId, entity: "list" }] },
      orderBy: { createdAt: "asc" },
    });
    expect(audit.map((row) => row.action)).toEqual([
      "list.create",
      "list_item.delete",
      "list_item.restore",
      "list.clear_checked",
    ]);
  });
});
