// board.int.test.ts: the lists migration's hand-written CHECKs hold in a real database (one default Grocery list, on a
// grocery list; positive quantities.

// A checked time exactly while checked), and the board reads lists and items in order, leaving deleted ones out.

import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import type { Principal } from "../principal";
import { listBoard, lockList } from "./board";

const db = getDb();
const display: Principal = {
  kind: "device",
  deviceId: "0199e000-0000-7000-8000-0000000000d1",
  permissions: { editEvents: true, editLists: true },
};

afterAll(async () => {
  await db.$disconnect();
});

describe("lists constraints", () => {
  it("LST-1: allows one default list, only a grocery one, and only as true", async () => {
    const grocery = await db.list.create({
      data: {
        name: "Grocery",
        color: "lime",
        icon: "🛒",
        type: "grocery",
        isDefaultGrocery: true,
        sortOrder: 0,
      },
    });
    await expect(
      db.list.create({
        data: {
          name: "Another",
          color: "lime",
          icon: "🛒",
          type: "grocery",
          isDefaultGrocery: true,
          sortOrder: 1,
        },
      }),
    ).rejects.toThrow(/is_default_grocery/);
    await expect(
      db.list.create({
        data: {
          name: "Jobs",
          color: "sky",
          icon: "✅",
          type: "todo",
          isDefaultGrocery: false,
          sortOrder: 1,
        },
      }),
    ).rejects.toThrow(/list_default_grocery_check/);
    await db.list.delete({ where: { id: grocery.id } });
    await expect(
      db.list.create({
        data: {
          name: "Jobs",
          color: "sky",
          icon: "✅",
          type: "todo",
          isDefaultGrocery: true,
          sortOrder: 1,
        },
      }),
    ).rejects.toThrow(/list_default_grocery_check/);
  });

  it("LST-2: refuses a quantity of 0 or less, and a checked time out of step with checked", async () => {
    const list = await db.list.create({
      data: { name: "Hardware", color: "slate", icon: "🔧", type: "generic", sortOrder: 5 },
    });
    const item = (data: Record<string, unknown>) =>
      db.listItem.create({ data: { listId: list.id, text: "Nails", sortOrder: 1, ...data } });
    await expect(item({ quantity: 0 })).rejects.toThrow(/list_item_quantity_check/);
    await expect(item({ quantity: -2 })).rejects.toThrow(/list_item_quantity_check/);
    await expect(item({ checked: true })).rejects.toThrow(/list_item_checked_check/);
    await expect(item({ checked: false, checkedAt: new Date() })).rejects.toThrow(
      /list_item_checked_check/,
    );
    await expect(
      item({ quantity: 0.5, checked: true, checkedAt: new Date() }),
    ).resolves.toBeDefined();
  });
});

describe("listBoard", () => {
  it("LST-1, LST-3: lists in order; unchecked items in order, then checked ones, last checked first; nothing deleted", async () => {
    await db.listItem.deleteMany();
    await db.list.deleteMany();
    const second = await db.list.create({
      data: { name: "Trip", color: "teal", icon: "🧳", type: "generic", sortOrder: 2 },
    });
    const first = await db.list.create({
      data: {
        name: "Grocery",
        color: "lime",
        icon: "🛒",
        type: "grocery",
        isDefaultGrocery: true,
        sortOrder: 1,
      },
    });
    await db.list.create({
      data: {
        name: "Gone",
        color: "rose",
        icon: "🎁",
        type: "generic",
        sortOrder: 0,
        deletedAt: new Date(),
      },
    });
    const add = (text: string, sortOrder: number, extra: Record<string, unknown> = {}) =>
      db.listItem.create({ data: { listId: first.id, text, sortOrder, ...extra } });
    await add("Bread", 2);
    await add("Milk", 1);
    await add("Jam", 1.5);
    await add("Butter", 0.5, { deletedAt: new Date() });
    await add("Apples", 3, { checked: true, checkedAt: new Date("2032-02-11T10:00:00Z") });
    await add("Pears", 4, { checked: true, checkedAt: new Date("2032-02-11T12:00:00Z") });

    const board = await listBoard(db, display);
    expect(board.map((list) => list.name)).toEqual(["Grocery", "Trip"]);
    const [grocery] = board;
    expect(grocery?.items.map((item) => item.text)).toEqual([
      "Milk",
      "Jam",
      "Bread",
      "Pears",
      "Apples",
    ]);
    expect(grocery?.uncheckedCount).toBe(3);
    expect(grocery?.isDefaultGrocery).toBe(true);
    expect(board[1]?.id).toBe(second.id);
    expect(board[1]?.items).toEqual([]);
  });

  it("LST-5: locks a live list, and refuses a deleted or unknown one", async () => {
    const live = await db.list.create({
      data: { name: "Locked", color: "slate", icon: "📝", type: "generic", sortOrder: 9 },
    });
    const gone = await db.list.create({
      data: {
        name: "Gone too",
        color: "slate",
        icon: "📝",
        type: "generic",
        sortOrder: 9,
        deletedAt: new Date(),
      },
    });
    await db.$transaction((tx) => lockList(tx, live.id));
    await expect(db.$transaction((tx) => lockList(tx, gone.id))).rejects.toThrow(/no such list/);
    await expect(
      db.$transaction((tx) => lockList(tx, "0199e000-0000-7000-8000-00000000ffff")),
    ).rejects.toThrow(/no such list/);
  });
});
