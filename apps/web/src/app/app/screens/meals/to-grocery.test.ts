// to-grocery.test.ts: the add-to-groceries preview follows the server's rules.

// Lines summed per recipe ingredient at the top of a range, milk from two recipes merging into the milk on the list,
// lines merging by product, staples starting unticked, and meals in hidden slots or of deleted recipes left out.

import { parseIngredientLines } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  chooseOf,
  excludeOf,
  initiallyTicked,
  portionsOf,
  previewLines,
  previewMerge,
  type PreviewRecipe,
} from "./to-grocery";

/**
 * A recipe from its lines.
 *
 * @param id - Its id.
 * @param lines - Its ingredient lines.
 * @returns The recipe.
 */
function recipe(id: string, lines: string[]): PreviewRecipe {
  return { id, title: id, servings: 4, ingredients: parseIngredientLines(lines) };
}

const pancakes = recipe("pancakes", ["300 ml milk", "2 eggs", "Salt"]);
const porridge = recipe("porridge", ["200 ml milk", "80 g oats"]);

describe("the add-to-groceries preview", () => {
  // The server merges the same way (planMerge in to-grocery.ts), so the preview says what Add will do.
  it("MEAL-4: merges milk from two recipes into the milk already on the list", () => {
    const lines = previewLines([
      { recipe: pancakes, factor: 1 },
      { recipe: porridge, factor: 1 },
    ]);
    const ticked = new Set(lines.map((line) => line.key));
    const preview = previewMerge(
      lines,
      ticked,
      [{ id: "milk-item", text: "Milk", quantity: 1, unit: "l" }],
      "metric",
    );
    expect(preview.fates.get("pancakes:0")).toEqual({ kind: "adds", to: "Milk" });
    expect(preview.fates.get("porridge:0")).toEqual({ kind: "adds", to: "Milk" });
    expect(preview.fates.get("pancakes:1")).toEqual({ kind: "new" });
    expect(preview).toMatchObject({ merged: 1, added: 3 });
  });

  // LST-10: a line saved with a product, or one whose key a cached product holds, merges into that product's item.
  it("LST-10: merges a line into its product's item whatever each is called", () => {
    const saved = recipe("latte", ["200 ml whole milk"]);
    const linked: PreviewRecipe = {
      ...saved,
      ingredients: saved.ingredients.map((line) => ({ ...line, productId: "p-milk" })),
    };
    const older = recipe("cocoa", ["250 ml whole milk"]);
    const milk = [
      { id: "milk-item", text: "Milk", quantity: 1, unit: "l" as const, productId: "p-milk" },
    ];
    const lines = previewLines(
      [
        { recipe: linked, factor: 1 },
        { recipe: older, factor: 1 },
      ],
      new Map([["whole milk", "p-milk"]]),
    );
    expect(lines.map((line) => line.productId)).toEqual(["p-milk", "p-milk"]);
    const preview = previewMerge(lines, new Set(lines.map((line) => line.key)), milk, "metric");
    expect(preview.fates.get("latte:0")).toEqual({ kind: "adds", to: "Milk" });
    expect(preview.fates.get("cocoa:0")).toEqual({ kind: "adds", to: "Milk" });
    // Without the cached products, the older line goes by its name, which isn't the item's.
    const unknown = previewLines([{ recipe: older, factor: 1 }]);
    expect(
      previewMerge(unknown, new Set(["cocoa:0"]), milk, "metric").fates.get("cocoa:0"),
    ).toEqual({
      kind: "new",
    });
  });

  // LST-12: as the server adds them, each product of an "and" line, and the one chosen of an "or" line.
  it("LST-12: adds each product of an and line, and the one chosen of an or line", () => {
    const [both, choice] = recipe("toast", ["salt and pepper", "butter or margarine"]).ingredients;
    if (both === undefined || choice === undefined) throw new Error("Two lines read.");
    const toast: PreviewRecipe = {
      id: "toast",
      title: "toast",
      servings: 4,
      ingredients: [
        { ...both, productId: "p-salt", productIds: ["p-salt", "p-pepper"] },
        { ...choice, productId: "p-butter", productIds: ["p-butter", "p-marg"], either: true },
      ],
    };
    const lines = previewLines([{ recipe: toast, factor: 1 }]);
    expect(lines.map((line) => [line.productIds, line.either])).toEqual([
      [["p-salt", "p-pepper"], false],
      [["p-butter", "p-marg"], true],
    ]);
    const ticked = new Set(lines.map((line) => line.key));
    const pepper = [
      { id: "pepper-item", text: "Pepper", quantity: null, unit: null, productId: "p-pepper" },
    ];
    const names = new Map([
      ["p-salt", "salt"],
      ["p-pepper", "pepper"],
      ["p-butter", "butter"],
      ["p-marg", "margarine"],
    ]);
    // Salt is new and pepper joins the pepper on the list: three products, one already there.
    expect(previewMerge(lines, ticked, pepper, "metric", { names })).toMatchObject({
      added: 2,
      merged: 1,
    });
    const chosen = new Map([["toast:1", 1]]);
    const margarine = [
      { id: "marg-item", text: "Margarine", quantity: null, unit: null, productId: "p-marg" },
    ];
    expect(
      previewMerge(lines, ticked, margarine, "metric", { chosen, names }).fates.get("toast:1"),
    ).toEqual({
      kind: "adds",
      to: "Margarine",
    });
    expect(chooseOf(lines, chosen)).toEqual([{ recipeId: "toast", index: 1, part: 1 }]);
    expect(chooseOf(lines, new Map())).toEqual([]);
  });

  it("MEAL-4: sums a recipe planned twice into one line, at the top of a range", () => {
    const omelette = recipe("omelette", ["2-3 eggs"]);
    const lines = previewLines([
      { recipe: omelette, factor: 1 },
      { recipe: omelette, factor: 1 },
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.qty).toBe(6);
  });

  it("MEAL-4: starts pantry staples unticked, and sends them as left out", () => {
    const lines = previewLines([{ recipe: pancakes, factor: 1 }]);
    const ticked = initiallyTicked(lines);
    expect(ticked.has("pancakes:2")).toBe(false);
    expect(ticked.has("pancakes:0")).toBe(true);
    expect(excludeOf(lines, ticked)).toEqual([{ recipeId: "pancakes", index: 2 }]);
  });

  // #234: a hidden slot's meals are kept but never added, even from a week cached before the slot was hidden.
  it("MEAL-4: leaves out meals in hidden slots, and deleted recipes", () => {
    const recipes = new Map([
      ["pancakes", pancakes],
      ["porridge", porridge],
    ]);
    const portions = portionsOf(
      [
        { slotId: "breakfast", recipe: { id: "pancakes", deleted: false } },
        { slotId: "hidden", recipe: { id: "porridge", deleted: false } },
        { slotId: "breakfast", recipe: { id: "porridge", deleted: true } },
        { slotId: "breakfast", recipe: null },
      ],
      recipes,
      new Set(["breakfast"]),
    );
    expect(portions.map((portion) => portion.recipe.id)).toEqual(["pancakes"]);
  });
});
