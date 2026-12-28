// items.int.test.ts: list items under load: many adds at once from two principals, some of them replays, all land
// exactly once, with distinct places.

// None is refused. Guards the row lock that queues item writes.

import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import type { Principal } from "../principal";
import { createListItem } from "./items";

const db = getDb();
const phone: Principal = { kind: "user", userId: "user-a", memberId: "member-a", role: "adult" };
const display: Principal = {
  kind: "device",
  deviceId: "display-1",
  permissions: { editEvents: true, editLists: true },
};

afterAll(async () => {
  await db.$disconnect();
});

/**
 * A fixed UUIDv7-shaped id for the n-th item.
 *
 * @param n - The item's number.
 * @returns The id.
 */
function itemId(n: number): string {
  return `019a2000-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
}

describe("concurrent adds", () => {
  it("LST-5: 50 concurrent adds from two principals, five replayed, leave exactly 50 items with distinct sort keys and no 409", async () => {
    const list = await db.list.create({
      data: { name: "Party", color: "rose", icon: "🎉", type: "generic", sortOrder: 0 },
    });
    const adds = Array.from({ length: 50 }, (_, n) =>
      createListItem(db, n % 2 === 0 ? phone : display, list.id, {
        id: itemId(n),
        text: `Item ${String(n)}`,
        quantity: null,
        unit: null,
        assigneeId: null,
      }),
    );
    // Five of them are sent again at the same time, as a queue replaying after a dropped answer would.
    const replays = [3, 11, 20, 33, 47].map((n) =>
      createListItem(db, phone, list.id, {
        id: itemId(n),
        text: `Item ${String(n)}`,
        quantity: null,
        unit: null,
        assigneeId: null,
      }),
    );
    const results = await Promise.all([...adds, ...replays]);
    expect(results.filter((result) => result.created)).toHaveLength(50);
    const rows = await db.listItem.findMany({ where: { listId: list.id } });
    expect(rows).toHaveLength(50);
    expect(new Set(rows.map((row) => row.sortOrder)).size).toBe(50);
  }, 60_000);
});
