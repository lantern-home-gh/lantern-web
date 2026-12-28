// focus.test.ts: where the focus goes once the Meals week's editor closes on a write: a saved meal's card, a deleted
// meal's neighbour in its cell, the emptied cell's "+", or nothing for the screen's fallback.

import { describe, expect, it } from "vitest";
import { addFocusKey, entryFocusKey, mealEditFocus, type MealEdit } from "./focus";

const CELL = "2031-03-12/dinner";

/**
 * A delete from a cell that held the given meals.
 *
 * @param entryId - The meal deleted.
 * @param cellEntryIds - The cell's meals as the editor opened.
 * @returns The edit.
 */
const deleted = (entryId: string, cellEntryIds: readonly string[]): MealEdit => ({
  kind: "deleted",
  entryId,
  cell: CELL,
  cellEntryIds,
});

describe("mealEditFocus", () => {
  // The bug this guards against (#1396): adding a meal from an empty cell's "+" took the "+" away, and the focus fell
  // to the page; the new card takes it.
  it("focuses a saved meal's card, wherever it now is", () => {
    const present = new Set([
      entryFocusKey("a"),
      entryFocusKey("new"),
      addFocusKey("2031-03-13/lunch"),
    ]);
    expect(mealEditFocus({ kind: "saved", entryId: "new" }, present)).toBe(entryFocusKey("new"));
  });

  it("leaves a saved meal whose card isn't on screen to the fallback", () => {
    expect(mealEditFocus({ kind: "saved", entryId: "gone" }, new Set([entryFocusKey("a")]))).toBe(
      null,
    );
  });

  it("hands a deleted meal's focus to the next meal in its cell", () => {
    const present = new Set([entryFocusKey("a"), entryFocusKey("c"), entryFocusKey("elsewhere")]);
    expect(mealEditFocus(deleted("b", ["a", "b", "c"]), present)).toBe(entryFocusKey("c"));
  });

  it("goes back to the meal before when the last in its cell was deleted", () => {
    const present = new Set([entryFocusKey("a"), entryFocusKey("b")]);
    expect(mealEditFocus(deleted("c", ["a", "b", "c"]), present)).toBe(entryFocusKey("b"));
  });

  it("passes over a neighbour that has gone meanwhile", () => {
    const present = new Set([entryFocusKey("a")]);
    expect(mealEditFocus(deleted("b", ["a", "b", "c"]), present)).toBe(entryFocusKey("a"));
  });

  it("focuses the emptied cell's add button once its only meal is deleted", () => {
    const present = new Set([entryFocusKey("other"), addFocusKey(CELL)]);
    expect(mealEditFocus(deleted("a", ["a"]), present)).toBe(addFocusKey(CELL));
  });

  // The phone's list of days has no "+" per cell, so an emptied cell leaves the focus to the screen's heading.
  it("leaves an emptied cell without an add button to the fallback", () => {
    expect(mealEditFocus(deleted("a", ["a"]), new Set([entryFocusKey("other")]))).toBe(null);
  });
});
