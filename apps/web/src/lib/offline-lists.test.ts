// offline-lists.test.ts: the board overlay.

// Every kind of waiting list write folds into the server's board in queue order, marking what it changed, filing new
// grocery items as the server will, and never undoing a waiting change when the server's copy is older.

import { Temporal, itemAssignees, type List, type ListItem } from "@app/shared";
import type { MutationKey } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { applyPendingListWrites, type ListWriteVariables } from "./offline-lists";
import { LIST_WRITES } from "./offline-writes-lists";

const NOW = Temporal.Instant.from("2032-02-11T12:00:00Z");
const LIST = "0190f3a0-0000-7000-8000-0000000000a1";

// An item with defaults, on the grocery list.
const item = (
  id: string,
  text: string,
  sortOrder: number,
  extra: Partial<ListItem> = {},
): ListItem => ({
  id,
  listId: LIST,
  text,
  quantity: null,
  unit: null,
  category: null,
  assigneeIds: [],
  assigneeId: null,
  checked: false,
  checkedAt: null,
  sortOrder,
  recipeIds: [],
  dueDate: null,
  dueTime: null,
  note: null,
  ...extra,
});

const BOARD: List[] = [
  {
    id: LIST,
    name: "Grocery",
    color: "lime",
    icon: "🛒",
    type: "grocery",
    isDefaultGrocery: true,
    sortOrder: 0,
    uncheckedCount: 2,
    items: [
      item("a", "Milk", 1, { category: "dairy_eggs" }),
      item("b", "Bread", 2, { category: "bakery" }),
    ],
  },
];

// A to-do list, empty, for the cases that fill it.
const TODOS: List = {
  id: LIST,
  name: "Jobs",
  color: "teal",
  icon: "✅",
  type: "todo",
  isDefaultGrocery: false,
  sortOrder: 0,
  uncheckedCount: 0,
  items: [],
};

// A write as the queue lists it.
const write = (key: MutationKey, variables: ListWriteVariables) => ({ key, variables });

const fold = (writes: ReturnType<typeof write>[], board = BOARD) =>
  applyPendingListWrites(board, writes, NOW);

const texts = (lists: ReturnType<typeof fold>) => lists[0]?.items.map((row) => row.text);

describe("applyPendingListWrites", () => {
  it("LST-7: adds a waiting item at the top, filed under its aisle", () => {
    const [grocery] = fold([
      write(LIST_WRITES.createItem, {
        listId: LIST,
        body: { id: "c", text: "2 bananas", quantity: null, unit: null, assigneeId: null },
      }),
      write(LIST_WRITES.createItem, {
        listId: LIST,
        body: { id: "d", text: "Paper towels", quantity: null, unit: null, assigneeId: null },
      }),
    ]);
    // By the starter map, as the server files a new product (LST-2): the household's keywords are retired (#445).
    expect(grocery?.items.map((row) => [row.text, row.category, row.pending])).toEqual([
      ["Paper towels", "household", true],
      ["2 bananas", "produce", true],
      ["Milk", "dairy_eggs", undefined],
      ["Bread", "bakery", undefined],
    ]);
    expect(grocery?.uncheckedCount).toBe(4);
  });

  // LST-10: a waiting add names its product and takes its category, as the server will, so it doesn't jump.
  it("LST-10: names a waiting grocery add by its cached product and files it under the product's category", () => {
    const oat = { id: "p-oat", name: "Oat milk", category: "beverages" as const };
    const [grocery] = applyPendingListWrites(
      BOARD,
      [
        write(LIST_WRITES.createItem, {
          listId: LIST,
          body: { id: "e", text: "2 oat milk", quantity: null, unit: null, assigneeId: null },
        }),
      ],
      NOW,
      new Map([["oat milk", oat]]),
    );
    expect(grocery?.items[0]).toMatchObject({
      text: "2 oat milk",
      product: { id: "p-oat", name: "Oat milk" },
      category: "beverages",
    });
  });

  // As the server adds it: an add without a store is for its product's, and one with a store, or null, keeps its own.
  it("LST-9: shows a waiting add for its cached product's store unless it names one", () => {
    const guac = { id: "p-guac", name: "Guacamole", category: "deli" as const, storeId: "s-club" };
    const add = (id: string, storeId?: string | null) =>
      write(LIST_WRITES.createItem, {
        listId: LIST,
        body: {
          id,
          text: "Guacamole",
          quantity: null,
          unit: null,
          assigneeId: null,
          ...(storeId === undefined ? {} : { storeId }),
        },
      });
    const [grocery] = applyPendingListWrites(
      BOARD,
      [add("g1"), add("g2", "s-shop"), add("g3", null)],
      NOW,
      new Map([["guacamole", guac]]),
    );
    const storeOf = (id: string) => grocery?.items.find((row) => row.id === id)?.storeId;
    expect([storeOf("g1"), storeOf("g2"), storeOf("g3")]).toEqual(["s-club", "s-shop", null]);
  });

  // #428's review: the overlay must file as the server does, or the row jumps when the write lands.
  it("LST-10: files a waiting rename by its new name's product, and a product without a category under none", () => {
    // Bananas filed under no aisle by an adult: the product's own category wins over the starter map's produce.
    const products = new Map([
      ["oat milk", { id: "p-oat", name: "Oat milk", category: "beverages" as const }],
      ["banana", { id: "p-ban", name: "Bananas", category: null }],
    ]);
    const [grocery] = applyPendingListWrites(
      BOARD,
      [
        write(LIST_WRITES.updateItem, { listId: LIST, itemId: "a", body: { text: "Oat milk" } }),
        write(LIST_WRITES.updateItem, {
          listId: LIST,
          itemId: "b",
          body: { text: "Paper towels" },
        }),
        write(LIST_WRITES.createItem, {
          listId: LIST,
          body: { id: "g", text: "bananas", quantity: null, unit: null, assigneeId: null },
        }),
      ],
      NOW,
      products,
    );
    const byId = new Map((grocery?.items ?? []).map((row) => [row.id, row]));
    expect(byId.get("a")).toMatchObject({ product: { id: "p-oat" }, category: "beverages" });
    expect(byId.get("b")).toMatchObject({ product: null, category: "household" });
    expect(byId.get("g")).toMatchObject({ product: { id: "p-ban" }, category: null });
  });

  it("LST-7: checks, edits, and unchecks in order, the checked item after the unchecked ones", () => {
    const lists = fold([
      write(LIST_WRITES.updateItem, { listId: LIST, itemId: "a", body: { checked: true } }),
      write(LIST_WRITES.updateItem, { listId: LIST, itemId: "b", body: { text: "Rye bread" } }),
    ]);
    expect(texts(lists)).toEqual(["Rye bread", "Milk"]);
    const milk = lists[0]?.items[1];
    expect(milk).toMatchObject({ checked: true, pending: true });
    expect(milk?.checkedAt?.equals(NOW)).toBe(true);
    const back = fold([
      write(LIST_WRITES.updateItem, { listId: LIST, itemId: "a", body: { checked: true } }),
      write(LIST_WRITES.updateItem, { listId: LIST, itemId: "a", body: { checked: false } }),
    ]);
    expect(back[0]?.items[0]).toMatchObject({ text: "Milk", checked: false, checkedAt: null });
  });

  it("LST-8: shows who a queued check names, keeps it without one, and clears it on an uncheck", () => {
    const chose = fold([
      write(LIST_WRITES.updateItem, {
        listId: LIST,
        itemId: "a",
        body: { checked: true, checkedBy: "member-sam" },
      }),
    ]);
    expect(chose[0]?.items[1]).toMatchObject({ checked: true, checkedBy: "member-sam" });
    const back = fold([
      write(LIST_WRITES.updateItem, {
        listId: LIST,
        itemId: "a",
        body: { checked: true, checkedBy: "member-sam" },
      }),
      write(LIST_WRITES.updateItem, { listId: LIST, itemId: "a", body: { checked: false } }),
    ]);
    expect(back[0]?.items[0]).toMatchObject({ checked: false, checkedBy: null });
  });

  // A to-do dated offline keeps its day on screen, and clearing the day clears its time, as the server does (LST-8).
  it("LST-8: folds a waiting to-do's due day, time, and note, and a cleared day takes its time", () => {
    const todos: List[] = [
      {
        id: LIST,
        name: "Jobs",
        color: "teal",
        icon: "✅",
        type: "todo",
        isDefaultGrocery: false,
        sortOrder: 0,
        uncheckedCount: 1,
        items: [item("a", "Call the plumber", 1)],
      },
    ];
    const dated = fold(
      [
        write(LIST_WRITES.updateItem, {
          listId: LIST,
          itemId: "a",
          body: {
            dueDate: Temporal.PlainDate.from("2032-02-12"),
            dueTime: "09:30",
            note: "Boiler",
          },
        }),
      ],
      todos,
    );
    expect(dated[0]?.items[0]).toMatchObject({ dueTime: "09:30", note: "Boiler", pending: true });
    expect(dated[0]?.items[0]?.dueDate?.toString()).toBe("2032-02-12");
    const cleared = fold(
      [
        write(LIST_WRITES.updateItem, {
          listId: LIST,
          itemId: "a",
          body: { dueDate: Temporal.PlainDate.from("2032-02-12"), dueTime: "09:30" },
        }),
        write(LIST_WRITES.updateItem, { listId: LIST, itemId: "a", body: { dueDate: null } }),
      ],
      todos,
    );
    expect(cleared[0]?.items[0]).toMatchObject({ dueDate: null, dueTime: null });
  });

  // #648: a waiting to-do for several people shows them as the server will store them (once each, in id order, the
  // first as the one-person field still answered for older bundles), and a write that doesn't name them keeps them.
  it("LST-8: folds a waiting write's people as the server stores them", () => {
    const people = { assigneeIds: ["m-a", "m-b"], assigneeId: "m-a" };
    const todos: List[] = [
      { ...TODOS, items: [item("a", "Plan the party", 1, people), item("b", "Book the vet", 2)] },
    ];
    const lists = fold(
      [
        write(LIST_WRITES.createItem, {
          listId: LIST,
          body: {
            id: "c",
            text: "Buy the cake",
            quantity: null,
            unit: null,
            assigneeIds: ["m-b", "m-a", "m-b"],
            assigneeId: null,
          },
        }),
        write(LIST_WRITES.updateItem, { listId: LIST, itemId: "a", body: { text: "Plan it" } }),
        write(LIST_WRITES.updateItem, {
          listId: LIST,
          itemId: "b",
          body: { assigneeIds: ["m-c"] },
        }),
      ],
      todos,
    );
    const byId = new Map((lists[0]?.items ?? []).map((row) => [row.id, row]));
    expect(byId.get("c")).toMatchObject(people);
    expect(byId.get("a")).toMatchObject({ text: "Plan it", ...people });
    expect(byId.get("b")).toMatchObject({ assigneeIds: ["m-c"], assigneeId: "m-c" });
    const cleared = fold(
      [write(LIST_WRITES.updateItem, { listId: LIST, itemId: "a", body: { assigneeIds: [] } })],
      todos,
    );
    expect(cleared[0]?.items[0]).toMatchObject({ assigneeIds: [], assigneeId: null });
  });

  // Writes queued before #648 name one person in `assigneeId`, and a board cached then (not parsed again on restore)
  // has items without `assigneeIds`: both still read as that one person.
  it("LST-2: reads writes and a cached board from before several people as one person", () => {
    const todos: List[] = [
      {
        ...TODOS,
        items: [item("a", "Call the plumber", 1, { assigneeIds: undefined, assigneeId: "m-a" })],
      },
    ];
    const lists = fold(
      [
        write(LIST_WRITES.createItem, {
          listId: LIST,
          body: { id: "c", text: "Buy the cake", quantity: null, unit: null, assigneeId: "m-b" },
        }),
        write(LIST_WRITES.updateItem, { listId: LIST, itemId: "a", body: { note: "Boiler" } }),
      ],
      todos,
    );
    const [created, kept] = lists[0]?.items ?? [];
    expect(created).toMatchObject({ assigneeIds: ["m-b"], assigneeId: "m-b" });
    expect(kept).toMatchObject({ note: "Boiler", assigneeId: "m-a" });
    expect(kept === undefined ? [] : itemAssignees(kept)).toEqual(["m-a"]);
    const moved = fold(
      [write(LIST_WRITES.updateItem, { listId: LIST, itemId: "a", body: { assigneeId: "m-b" } })],
      todos,
    );
    expect(moved[0]?.items[0]).toMatchObject({ assigneeIds: ["m-b"], assigneeId: "m-b" });
  });

  it("LST-3: moves, deletes, clears, and restores", () => {
    expect(
      texts(
        fold([write(LIST_WRITES.moveItem, { listId: LIST, itemId: "a", body: { afterId: "b" } })]),
      ),
    ).toEqual(["Bread", "Milk"]);
    expect(
      texts(
        fold([write(LIST_WRITES.moveItem, { listId: LIST, itemId: "b", body: { afterId: null } })]),
      ),
    ).toEqual(["Bread", "Milk"]);
    expect(texts(fold([write(LIST_WRITES.deleteItem, { listId: LIST, itemId: "a" })]))).toEqual([
      "Bread",
    ]);
    expect(
      texts(
        fold([
          write(LIST_WRITES.updateItem, { listId: LIST, itemId: "a", body: { checked: true } }),
          write(LIST_WRITES.clearChecked, { listId: LIST, itemIds: ["a", "b"] }),
        ]),
      ),
    ).toEqual(["Bread"]);
    const deleted = BOARD[0]?.items[0];
    if (deleted === undefined) throw new Error("Milk is on the board.");
    expect(
      texts(
        fold([
          write(LIST_WRITES.deleteItem, { listId: LIST, itemId: "a" }),
          write(LIST_WRITES.restoreItems, { listId: LIST, itemIds: ["a"], items: [deleted] }),
        ]),
      ),
    ).toEqual(["Milk", "Bread"]);
  });

  it("LST-1: adds, renames, and moves lists", () => {
    const lists = fold([
      write(LIST_WRITES.createList, {
        body: { id: "trip", name: "Trip", color: "teal", icon: "🧳", type: "generic" },
      }),
      write(LIST_WRITES.updateList, { listId: "trip", body: { name: "Lake trip", sortOrder: 0 } }),
    ]);
    expect(lists.map((list) => [list.name, list.sortOrder, list.pending])).toEqual([
      ["Lake trip", 0, true],
      ["Grocery", 1, undefined],
    ]);
  });

  // A refetch can bring the server's copy from before a waiting write; the write stays applied over it.
  it("LST-7: keeps a waiting check over a board fetched before it", () => {
    const [grocery] = fold([
      write(LIST_WRITES.updateItem, { listId: LIST, itemId: "a", body: { checked: true } }),
    ]);
    expect(grocery?.items.find((row) => row.id === "a")?.checked).toBe(true);
  });
});

describe("comments", () => {
  const ME = "0190f3a0-0000-7000-8000-0000000000c1";
  const LINK = "https://www.example.com/products/isaac-sconce";
  const saved = {
    id: "c1",
    memberId: ME,
    text: "The brass one",
    createdAt: Temporal.Instant.from("2031-03-01T10:00:00Z"),
    links: [],
  };
  const withComment = BOARD.map((list) => ({
    ...list,
    items: list.items.map((row) => (row.id === "a" ? { ...row, comments: [saved] } : row)),
  }));
  const addComment = write(LIST_WRITES.addComment, {
    listId: LIST,
    itemId: "a",
    memberId: ME,
    body: { id: "c2", text: `What about ${LINK}?` },
  });

  it("LST-13: shows a waiting comment last, with its link waiting too, and leaves the item as it is", () => {
    const row = fold([addComment], withComment)[0]?.items[0];
    expect(row?.comments?.map((comment) => comment.id)).toEqual(["c1", "c2"]);
    expect(row?.comments?.[1]).toMatchObject({
      memberId: ME,
      createdAt: NOW,
      links: [{ url: LINK, status: "waiting" }],
      pending: true,
    });
    expect(row?.pending).toBeUndefined();
  });

  // A write that has gone through can stay in the queue's list for a moment after the board has its comment.
  it("LST-13: shows a comment once when the board already has it", () => {
    const sent = write(LIST_WRITES.addComment, {
      listId: LIST,
      itemId: "a",
      memberId: ME,
      body: { id: "c1", text: "The brass one" },
    });
    expect(fold([sent], withComment)[0]?.items[0]?.comments).toEqual([saved]);
  });

  it("LST-13: takes out a comment waiting to be deleted, one still waiting to be added included", () => {
    const remove = (commentId: string) =>
      write(LIST_WRITES.deleteComment, { listId: LIST, itemId: "a", commentId });
    expect(
      fold([addComment, remove("c1"), remove("c2")], withComment)[0]?.items[0]?.comments,
    ).toEqual([]);
  });
});
