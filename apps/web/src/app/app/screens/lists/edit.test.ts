// edit.test.ts: an item's inline edit as a patch: only the changed fields are sent, a blank or long text or a bad
// amount is refused before anything queues, a to-do's time needs a day, and a grocery item's store is sent.

import { Temporal, type ListItem } from "@app/shared";
import { describe, expect, it } from "vitest";
import { diffDraft, draftOf } from "./edit";

const ITEM: ListItem = {
  id: "00000000-0000-7000-8000-000000000001",
  listId: "00000000-0000-7000-8000-000000000000",
  text: "Flour",
  quantity: 1,
  unit: "kg",
  category: "baking_spices",
  assigneeIds: [],
  checked: true,
  checkedAt: null,
  sortOrder: 1,
  recipeIds: [],
  dueDate: null,
  dueTime: null,
  note: null,
};

describe("diffDraft", () => {
  it("sends nothing for an edit that changed nothing", () => {
    expect(diffDraft(ITEM, draftOf(ITEM))).toEqual({ ok: true, patch: null });
  });

  it("LST-3: sends only the changed fields, so a check made meanwhile stands", () => {
    const result = diffDraft(ITEM, {
      ...draftOf(ITEM),
      quantity: "1,5",
      assigneeIds: ["00000000-0000-7000-8000-00000000000a"],
    });
    expect(result).toEqual({
      ok: true,
      patch: { quantity: 1.5, assigneeIds: ["00000000-0000-7000-8000-00000000000a"] },
    });
  });

  it("LST-8: sends a to-do's people as a set: once each, and nothing for the same people in another order", () => {
    const [a, b] = ["00000000-0000-7000-8000-00000000000a", "00000000-0000-7000-8000-00000000000b"];
    const todo: ListItem = { ...ITEM, assigneeIds: [a, b] };
    expect(diffDraft(todo, { ...draftOf(todo), assigneeIds: [b, a] })).toEqual({
      ok: true,
      patch: null,
    });
    expect(diffDraft(todo, { ...draftOf(todo), assigneeIds: [b] })).toEqual({
      ok: true,
      patch: { assigneeIds: [b] },
    });
    expect(diffDraft(ITEM, { ...draftOf(ITEM), assigneeIds: [b, a, b] })).toEqual({
      ok: true,
      patch: { assigneeIds: [a, b] },
    });
  });

  it("clears the amount and unit, and trims the text", () => {
    expect(
      diffDraft(ITEM, { ...draftOf(ITEM), text: "  Bread flour ", quantity: " ", unit: null }),
    ).toEqual({
      ok: true,
      patch: { text: "Bread flour", quantity: null, unit: null },
    });
  });

  it("refuses a blank text and an amount the API wouldn't take", () => {
    expect(diffDraft(ITEM, { ...draftOf(ITEM), text: "  " })).toEqual({ ok: false, error: "text" });
    // A name past the API's 200 characters has its own error, not the blank name's "Give the item a name" (#1405).
    expect(diffDraft(ITEM, { ...draftOf(ITEM), text: "a".repeat(201) })).toEqual({
      ok: false,
      error: "textLength",
    });
    // Spaces around it don't count, as the name is saved trimmed.
    expect(diffDraft(ITEM, { ...draftOf(ITEM), text: ` ${"a".repeat(200)} ` })).toEqual({
      ok: true,
      patch: { text: "a".repeat(200) },
    });
    for (const quantity of ["0", "-2", "lots", "2000000"]) {
      expect(diffDraft(ITEM, { ...draftOf(ITEM), quantity }), quantity).toEqual({
        ok: false,
        error: "quantity",
      });
    }
  });
});

// LST-10: the editor names an item as its row does, by its product, and an untouched name sends nothing.
describe("a grocery item with a product", () => {
  const named = { ...ITEM, text: "plain flour", product: { id: "p", name: "Flour" } };

  it("LST-10: starts from the product's name and sends a text only when it changes", () => {
    expect(draftOf(named).text).toBe("Flour");
    expect(diffDraft(named, draftOf(named))).toEqual({ ok: true, patch: null });
    expect(diffDraft(named, { ...draftOf(named), text: "Rye flour" })).toMatchObject({
      patch: { text: "Rye flour" },
    });
  });
});

describe("a to-do's due day, time, and note", () => {
  const TODO: ListItem = { ...ITEM, quantity: null, unit: null, category: null, checked: false };

  it("LST-8: sends the day, the time, and the note when they change, trimmed", () => {
    const result = diffDraft(TODO, {
      ...draftOf(TODO),
      dueDate: "2031-10-24",
      dueTime: "18:30",
      note: "  Ask about the boiler ",
    });
    expect(result.ok && result.patch).toMatchObject({
      dueTime: "18:30",
      note: "Ask about the boiler",
    });
    expect(result.ok && result.patch?.dueDate?.toString()).toBe("2031-10-24");
  });

  it("LST-8: clears a day with its time, and refuses a time alone or a day that isn't one", () => {
    const dated: ListItem = {
      ...TODO,
      dueDate: Temporal.PlainDate.from("2031-10-24"),
      dueTime: "09:00",
    };
    expect(diffDraft(dated, { ...draftOf(dated), dueDate: "", dueTime: "" })).toEqual({
      ok: true,
      patch: { dueDate: null, dueTime: null },
    });
    expect(diffDraft(TODO, { ...draftOf(TODO), dueTime: "09:00" })).toEqual({
      ok: false,
      error: "dueTime",
    });
    expect(diffDraft(TODO, { ...draftOf(TODO), dueDate: "2031-02-30" })).toEqual({
      ok: false,
      error: "dueDate",
    });
  });

  it("LST-9: sends the store an item is for when it changes, and null for any store", () => {
    const shop = "00000000-0000-7000-8000-00000000a001";
    // An item from before stores, with no storeId on the wire, starts for any store and sends nothing untouched.
    expect(draftOf(ITEM).storeId).toBeNull();
    expect(diffDraft(ITEM, { ...draftOf(ITEM), storeId: shop })).toEqual({
      ok: true,
      patch: { storeId: shop },
    });
    const pinned = { ...ITEM, storeId: shop };
    expect(diffDraft(pinned, draftOf(pinned))).toEqual({ ok: true, patch: null });
    expect(diffDraft(pinned, { ...draftOf(pinned), storeId: null })).toEqual({
      ok: true,
      patch: { storeId: null },
    });
  });
});

describe("an edit made while the item changed elsewhere", () => {
  // #1344: the board refetches on change notices while the editor is open; only this editor's edits may be sent.
  it("LST-3: works the patch out against the item as the editor opened it, not as it is now", () => {
    const shop = "00000000-0000-7000-8000-00000000a001";
    const leo = "00000000-0000-7000-8000-00000000000a";
    const now: ListItem = { ...ITEM, storeId: shop, assigneeIds: [leo] };
    const draft = { ...draftOf(ITEM), quantity: "2" };
    expect(diffDraft(ITEM, draft)).toEqual({ ok: true, patch: { quantity: 2 } });
    // Against the live item, the store and the person set elsewhere would be taken off again.
    expect(diffDraft(now, draft)).toEqual({
      ok: true,
      patch: { quantity: 2, assigneeIds: [], storeId: null },
    });
  });
});
