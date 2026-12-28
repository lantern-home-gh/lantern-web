// merge.test.ts: the merge rules and the name key they use: lines of one product or name in units that add together
// become one, others stay apart.

// Lines added to a list grow the unchecked items already there.

import { describe, expect, it } from "vitest";
import { mergeIngredients, planMerge, type MergeLine } from "./merge";
import { normalizeName } from "./normalize";
import type { UnitCode } from "./units";

// A line with a recipe as its ref.
const line = (
  name: string,
  qty: number | null,
  unit: UnitCode | null,
  ref = "r1",
): MergeLine<string> => ({ name, qty, unit, refs: [ref] });

describe("normalizeName", () => {
  it.each([
    ["Eggs", "egg"],
    ["egg", "egg"],
    ["Jalapeños", "jalapeno"],
    ["cherry tomatoes", "cherry tomato"],
    ["berries", "berry"],
    ["peaches", "peach"],
    ["Bay leaves", "bay leaf"],
    ["asparagus", "asparagus"],
    ["hummus", "hummus"],
    ["couscous", "couscous"],
    ["molasses", "molasses"],
    ["Swiss", "swiss"],
    ["  Crème   fraîche! ", "creme fraiche"],
    ["glass", "glass"],
    ["!!!", ""],
  ])("MEAL-4: %j is %j", (name, key) => {
    expect(normalizeName(name)).toBe(key);
  });
});

describe("mergeIngredients", () => {
  it("MEAL-4: adds 2 cups milk and 250 ml milk in one unit", () => {
    const [milk, ...rest] = mergeIngredients(
      [line("milk", 2, "cup", "r1"), line("Milk", 250, "ml", "r2")],
      { system: "metric" },
    );
    expect(rest).toEqual([]);
    expect(milk?.unit).toBe("ml");
    expect(milk?.qty).toBeCloseTo(723.18, 1);
    expect(milk?.refs).toEqual(["r1", "r2"]);
  });

  it("MEAL-4: adds 500 g and 1 lb in the household's units", () => {
    const [metric] = mergeIngredients([line("beef", 500, "g"), line("beef", 1, "lb")], {
      system: "metric",
    });
    expect(metric?.unit).toBe("g");
    expect(metric?.qty).toBeCloseTo(953.59, 1);
    const [imperial] = mergeIngredients([line("beef", 500, "g"), line("beef", 1, "lb")], {
      system: "imperial",
    });
    expect(imperial?.unit).toBe("lb");
    expect(imperial?.qty).toBeCloseTo(2.1, 1);
  });

  it("MEAL-4: keeps a unit every line shares", () => {
    expect(
      mergeIngredients([line("sugar", 1, "cup"), line("sugar", 0.5, "cup")], { system: "metric" }),
    ).toEqual([{ name: "sugar", qty: 1.5, unit: "cup", refs: ["r1"] }]);
  });

  it("MEAL-4: keeps flour in cups and flour in grams apart, and cans apart from cloves", () => {
    const merged = mergeIngredients(
      [
        line("flour", 2, "cup"),
        line("flour", 200, "g"),
        line("garlic", 2, "clove"),
        line("garlic", 1, "head"),
      ],
      { system: "metric" },
    );
    expect(merged.map((item) => [item.name, item.qty, item.unit])).toEqual([
      ["flour", 2, "cup"],
      ["flour", 200, "g"],
      ["garlic", 2, "clove"],
      ["garlic", 1, "head"],
    ]);
  });

  it("MEAL-4: merges eggs and egg, and keeps one line for names without a quantity", () => {
    const merged = mergeIngredients(
      [
        line("eggs", 2, null, "r1"),
        line("Egg", 1, null, "r2"),
        line("salt", null, null),
        line("Salt", null, null),
      ],
      { system: "metric" },
    );
    expect(merged).toEqual([
      { name: "eggs", qty: 3, unit: null, refs: ["r1", "r2"] },
      { name: "salt", qty: null, unit: null, refs: ["r1"] },
    ]);
  });
});

describe("planMerge", () => {
  const existing = [
    { id: "i1", text: "Milk", quantity: 1, unit: "l" as const },
    { id: "i2", text: "eggs", quantity: 6, unit: null },
    { id: "i3", text: "flour", quantity: 500, unit: "g" as const },
  ];

  it("MEAL-4: grows unchecked items in their own units, and inserts the rest", () => {
    const plan = planMerge(
      existing,
      [
        line("milk", 500, "ml", "r1"),
        line("eggs", 2, null, "r2"),
        line("flour", 1, "cup"),
        line("basil", 1, "bunch"),
      ],
      { system: "metric" },
    );
    expect(plan.updates).toEqual([
      { id: "i1", quantity: 1.5, unit: "l", refs: ["r1"] },
      { id: "i2", quantity: 8, unit: null, refs: ["r2"] },
    ]);
    expect(plan.inserts.map((item) => [item.name, item.qty, item.unit])).toEqual([
      ["flour", 1, "cup"],
      ["basil", 1, "bunch"],
    ]);
  });

  // #416: quick add stores "2 large eggs" as "eggs, large", whose raw text keyed "eggs large" and never met a recipe's
  // eggs; the item's text is now read as a line is.
  it("LST-10: merges into an item quick add wrote with a note", () => {
    const plan = planMerge(
      [{ id: "i4", text: "eggs, large", quantity: 6, unit: null }],
      [line("Eggs", 2, null, "r1")],
      { system: "metric" },
    );
    expect(plan.updates).toEqual([{ id: "i4", quantity: 8, unit: null, refs: ["r1"] }]);
    expect(plan.inserts).toEqual([]);
  });

  // LST-10: once "scallions" and "spring onions" are one product, a recipe's and the list's are one thing.
  it("LST-10: merges lines and items of one product whatever their names, and keeps two products apart", () => {
    const onions = (name: string, qty: number, ref: string) => ({
      ...line(name, qty, null, ref),
      productId: "p-onion",
    });
    const plan = planMerge(
      [
        { id: "i5", text: "Spring onions", quantity: 2, unit: null, productId: "p-onion" },
        // Of another product, though its name is the same: never the onions' item.
        { id: "i6", text: "scallions", quantity: 1, unit: null, productId: "p-other" },
      ],
      [onions("scallions", 3, "r1"), onions("green onion", 1, "r2")],
      { system: "metric" },
    );
    expect(plan.updates).toEqual([{ id: "i5", quantity: 6, unit: null, refs: ["r1", "r2"] }]);
    expect(plan.inserts).toEqual([]);
  });

  it("LST-10: falls back to the name when the line or the item has no product", () => {
    const plan = planMerge(
      [
        { id: "i7", text: "milk", quantity: 1, unit: "l" as const },
        { id: "i8", text: "Oat milk", quantity: 1, unit: "l" as const, productId: "p-oat" },
      ],
      [
        { ...line("milk", 500, "ml", "r1"), productId: "p-milk" },
        line("oat milk", 250, "ml", "r2"),
      ],
      { system: "metric" },
    );
    expect(plan.updates).toEqual([
      { id: "i7", quantity: 1.5, unit: "l", refs: ["r1"] },
      { id: "i8", quantity: 1.25, unit: "l", refs: ["r2"] },
    ]);
    // An insert keeps its product.
    expect(
      planMerge([], [{ ...line("milk", 1, "l"), productId: "p-milk" }], { system: "metric" })
        .inserts[0]?.productId,
    ).toBe("p-milk");
  });

  it("MEAL-4: merges the incoming lines with each other before matching", () => {
    const plan = planMerge([], [line("lemon", 1, null, "r1"), line("lemons", 2, null, "r2")], {
      system: "metric",
    });
    expect(plan.updates).toEqual([]);
    expect(plan.inserts).toEqual([{ name: "lemon", qty: 3, unit: null, refs: ["r1", "r2"] }]);
  });
});
