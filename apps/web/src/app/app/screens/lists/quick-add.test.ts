// quick-add.test.ts: reading a quick-add line as an item: a leading amount and unit come off the text; what an item
// can't hold stays in the text as typed.

import { describe, expect, it } from "vitest";
import { parseQuickAdd } from "./quick-add";

describe("parseQuickAdd", () => {
  it("LST-1: reads an amount and a unit off the front", () => {
    expect(parseQuickAdd("2 l milk")).toEqual({ text: "milk", quantity: 2, unit: "l", note: null });
    expect(parseQuickAdd("  6 bananas ")).toEqual({
      text: "bananas",
      quantity: 6,
      unit: null,
      note: null,
    });
  });

  it("keeps an item without an amount as typed", () => {
    expect(parseQuickAdd("Washing-up liquid")).toEqual({
      text: "Washing-up liquid",
      quantity: null,
      unit: null,
      note: null,
    });
  });

  // LST-10: a grocery item's name is its product's, so the note goes apart there and shows under it; elsewhere it
  // stays in the text.
  it("LST-10: keeps a grocery item's note apart, after an amount or a comma, but not a range's", () => {
    expect(parseQuickAdd("2 large eggs", true)).toEqual({
      text: "eggs",
      quantity: 2,
      unit: null,
      note: "large",
    });
    expect(parseQuickAdd("milk, semi-skimmed", true)).toEqual({
      text: "milk",
      quantity: null,
      unit: null,
      note: "semi-skimmed",
    });
    expect(parseQuickAdd("2 l milk", true)).toEqual({
      text: "milk",
      quantity: 2,
      unit: "l",
      note: null,
    });
    expect(parseQuickAdd("2-3 apples, red", true)?.text).toBe("2-3 apples, red");
  });

  it("keeps a size word beside the name", () => {
    expect(parseQuickAdd("2 large eggs")).toEqual({
      text: "eggs, large",
      quantity: 2,
      unit: null,
      note: null,
    });
  });

  it("leaves a range in the text, since an item holds one quantity", () => {
    expect(parseQuickAdd("2-3 apples")).toEqual({
      text: "2-3 apples",
      quantity: null,
      unit: null,
      note: null,
    });
  });

  // "3 x milk" was once a product named "x milk", and "milk x3" kept its "x3".
  it.each([
    "3x milk",
    "3 x milk",
    "3 X milk",
    "3× milk",
    "3 × milk",
    "3×milk",
    "milk x3",
    "milk x 3",
    "milk ×3",
  ])("LST-1: reads the multiplier in %j as the amount", (line) => {
    expect(parseQuickAdd(line)).toEqual({ text: "milk", quantity: 3, unit: null, note: null });
  });

  it("keeps a size after a multiplier with the item, and an x that starts a word", () => {
    expect(parseQuickAdd("2 x 1 l milk")).toEqual({
      text: "milk, 1 l",
      quantity: 2,
      unit: null,
      note: null,
    });
    expect(parseQuickAdd("2 xl eggs")?.text).toBe("xl eggs");
    expect(parseQuickAdd("baking dish 9 x 13")?.text).toBe("baking dish 9 x 13");
  });

  // "1 knob butter" once went on the grocery list as a product called "knob butter".
  it("reads a knob as a unit", () => {
    expect(parseQuickAdd("1 knob butter, for frying", true)).toEqual({
      text: "butter",
      quantity: 1,
      unit: "knob",
      note: "for frying",
    });
  });

  it("ignores a blank line", () => {
    expect(parseQuickAdd("   ")).toBeNull();
  });
});
