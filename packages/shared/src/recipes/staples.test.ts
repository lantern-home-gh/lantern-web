// staples.test.ts: pantry staples match by their normalised name, so case and plurals don't matter, salt and pepper
// keep their words around them, and the rest of a recipe's ingredients aren't staples.

import { describe, expect, it } from "vitest";
import { isPantryStaple } from "./staples";

describe("isPantryStaple", () => {
  it("MEAL-4: knows salt, pepper, and oil, whatever their case", () => {
    expect(
      ["Salt", "sea salt", "Salt and pepper", "olive oil", "Ground black pepper"].map(
        isPantryStaple,
      ),
    ).toEqual([true, true, true, true, true]);
  });

  // #1014: recipes dress salt and pepper up, and join them, and these were ticked for the grocery list.
  it("MEAL-4: knows salt and pepper with the words recipes put around them, alone or joined", () => {
    expect(
      [
        "Fine pink Himalayan salt",
        "freshly ground black pepper",
        "flaky sea salt",
        "salt and freshly ground black pepper",
        "Fine pink Himalayan salt and freshly ground black pepper",
        "kosher salt & freshly cracked pepper",
        "salt + pepper",
      ].map(isPantryStaple),
    ).toEqual([true, true, true, true, true, true, true]);
  });

  it("MEAL-4: leaves what a recipe needs bought", () => {
    expect(
      [
        "eggs",
        "whole chicken",
        "plain flour",
        "salted butter",
        "red pepper",
        "ground beef",
        "black beans",
        "salt and vinegar crisps",
        "fine",
      ].map(isPantryStaple),
    ).toEqual([false, false, false, false, false, false, false, false, false]);
  });
});
