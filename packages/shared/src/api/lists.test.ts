// lists.test.ts: who a list item is for, as a write names them and as an item carries them, old shapes included.

import { describe, expect, it } from "vitest";
import { assigneesOf, itemAssignees, listItemSchema } from "./lists";

describe("assigneesOf", () => {
  it("LST-8: reads `assigneeIds` once each, in id order, over the one-person shorthand", () => {
    expect(assigneesOf({ assigneeIds: ["c", "a", "c"], assigneeId: "b" })).toEqual(["a", "c"]);
    expect(assigneesOf({ assigneeIds: [], assigneeId: "b" })).toEqual([]);
  });

  // A write queued before a to-do could be for several people names one in `assigneeId`, or null for no one.
  it("LST-2: reads the one-person shorthand when `assigneeIds` is left out", () => {
    expect(assigneesOf({ assigneeId: "b" })).toEqual(["b"]);
    expect(assigneesOf({ assigneeId: null })).toEqual([]);
  });

  it("LST-2: is undefined for a write that leaves the item's people as they are", () => {
    expect(assigneesOf({})).toBeUndefined();
  });
});

describe("itemAssignees", () => {
  it("LST-8: is the item's people", () => {
    expect(itemAssignees({ assigneeIds: ["a", "c"], assigneeId: "a" })).toEqual(["a", "c"]);
    expect(itemAssignees({ assigneeIds: [], assigneeId: null })).toEqual([]);
  });

  // #648's review: a board cached in IndexedDB before then comes back without `assigneeIds`, as does an idempotent
  // replay stored then; reading it as no one would drop the person it had.
  it("LST-8: falls back to the one person of an item saved before `assigneeIds`", () => {
    expect(itemAssignees({ assigneeId: "b" })).toEqual(["b"]);
    expect(itemAssignees({ assigneeId: null })).toEqual([]);
    expect(itemAssignees({})).toEqual([]);
  });
});

// #619's review: the server still answers the one-person field for bundles from before #619, whose schema requires it.
// This bundle mustn't, or answers without it, once a later release drops it, would fail to parse in tabs left open.
describe("listItemSchema", () => {
  it("LST-8: reads an item without the one-person field", () => {
    const item = {
      id: "0190f3a0-0000-7000-8000-0000000000a1",
      listId: "0190f3a0-0000-7000-8000-0000000000b1",
      text: "Plan the party",
      quantity: null,
      unit: null,
      category: null,
      assigneeIds: ["0190f3a0-0000-7000-8000-0000000000c1"],
      checked: false,
      checkedAt: null,
      sortOrder: 1,
      recipeIds: [],
      dueDate: null,
      dueTime: null,
      note: null,
    };
    expect(listItemSchema.parse(item).assigneeIds).toEqual(item.assigneeIds);
  });
});
