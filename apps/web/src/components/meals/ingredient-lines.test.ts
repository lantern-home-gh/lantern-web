// ingredient-lines.test.ts: a recipe's lists before they draw.

// Ingredients scaled to the servings chosen (doubling the servings doubles the flour, ranges included, and "salt to
// taste" untouched), each line named by its product, and lines kept in their sections.

import type { Ingredient } from "@app/shared";
import { describe, expect, it } from "vitest";
import { lineName, scaledIngredient, scaledLineName, sectionsOf } from "./ingredient-lines";

/**
 * An ingredient with the fields the scaling reads.
 *
 * @param fields - Those that differ from an empty line.
 * @returns The ingredient.
 */
function ingredient(fields: Partial<Ingredient>): Ingredient {
  return {
    text: "",
    qty: null,
    qtyMax: null,
    unit: null,
    name: "",
    note: null,
    section: null,
    productId: null,
    ...fields,
  };
}

describe("scaledIngredient", () => {
  it("MEAL-3: doubles the flour for twice the servings, and both ends of a range", () => {
    const flour = ingredient({
      text: "200 g plain flour",
      qty: 200,
      unit: "g",
      name: "plain flour",
    });
    expect(scaledIngredient(flour, 2)).toMatchObject({ qty: 400, unit: "g", name: "plain flour" });
    const garlic = ingredient({ qty: 2, qtyMax: 3, unit: "clove", name: "garlic" });
    expect(scaledIngredient(garlic, 1.5)).toMatchObject({ qty: 3, qtyMax: 4.5 });
  });

  it("leaves an ingredient without a quantity as written", () => {
    const salt = ingredient({ text: "Salt to taste", name: "salt" });
    expect(scaledIngredient(salt, 3)).toEqual(salt);
  });
});

describe("lineName", () => {
  // LST-10: renaming or merging a product renames it in every recipe, while the line keeps its own words.
  it("LST-10: names a line by its product while the products are loaded, and by its own name otherwise", () => {
    const flour = ingredient({
      text: "2 cups plain flour",
      name: "plain flour",
      productId: "p-flour",
    });
    const names = new Map([["p-flour", "Flour"]]);
    expect(lineName(flour, names)).toBe("Flour");
    expect(lineName(flour, new Map())).toBe("plain flour");
    expect(lineName({ ...flour, productId: null }, names)).toBe("plain flour");
  });

  // LST-12: a line naming several things shows each product's name, joined as the language joins a list.
  it("LST-12: joins the names of a line's several products, with or for a choice", () => {
    const both = ingredient({
      text: "salt and pepper",
      name: "salt and pepper",
      productId: "p-salt",
      productIds: ["p-salt", "p-pepper"],
    });
    const names = new Map([
      ["p-salt", "Sea salt"],
      ["p-pepper", "Black pepper"],
    ]);
    expect(lineName(both, names)).toBe("Sea salt and Black pepper");
    expect(lineName({ ...both, either: true }, names)).toBe("Sea salt or Black pepper");
    expect(lineName(both, new Map([["p-salt", "Sea salt"]]))).toBe("salt and pepper");
  });
});

describe("scaledLineName", () => {
  const lemons = ingredient({ text: "2 lemons", qty: 2, name: "lemons", productId: "p-lemon" });

  // Halving "2 lemons" once showed "1 lemons" and "½ lemons", since scaling changed only the amount.
  it("MEAL-3: names a count of several scaled to one or less in the singular", () => {
    expect(scaledLineName(lemons, 0.5, new Map())).toBe("lemon");
    expect(scaledLineName(lemons, 0.25, new Map())).toBe("lemon");
    expect(scaledLineName(lemons, 0.5, new Map([["p-lemon", "Lemons"]]))).toBe("Lemon");
    const tomatoes = ingredient({ qty: 1.5, name: "cherry tomatoes" });
    expect(scaledLineName(tomatoes, 0.5, new Map())).toBe("cherry tomato");
    expect(scaledLineName(ingredient({ qty: 3, name: "Berries" }), 0.25, new Map())).toBe("Berry");
    expect(scaledLineName(ingredient({ qty: 2, name: "red chillies" }), 0.5, new Map())).toBe(
      "red chilli",
    );
  });

  it("keeps the name when the count stays several, a unit carries the plural, or the writer wrote one", () => {
    expect(scaledLineName(lemons, 1, new Map())).toBe("lemons");
    expect(scaledLineName(lemons, 2, new Map())).toBe("lemons");
    const garlic = ingredient({ qty: 2, unit: "clove", name: "garlic cloves" });
    expect(scaledLineName(garlic, 0.5, new Map())).toBe("garlic cloves");
    expect(scaledLineName(ingredient({ qty: 1, name: "eggs" }), 0.5, new Map())).toBe("eggs");
    expect(scaledLineName(ingredient({ qty: 1, qtyMax: 2, name: "lemons" }), 0.5, new Map())).toBe(
      "lemon",
    );
    expect(scaledLineName(ingredient({ qty: 1, qtyMax: 3, name: "lemons" }), 0.5, new Map())).toBe(
      "lemons",
    );
  });

  // LST-12: only the last of several names could be made singular, so a line naming several keeps them all.
  it("LST-12: keeps the names of a line naming several products", () => {
    const both = ingredient({
      qty: 2,
      name: "lemons or limes",
      productId: "p-lemon",
      productIds: ["p-lemon", "p-lime"],
      either: true,
    });
    expect(scaledLineName(both, 0.5, new Map())).toBe("lemons or limes");
  });
});

describe("sectionsOf", () => {
  // A section that comes back later is a new group: the recipe's order wins over gathering by name.
  it("groups consecutive lines by section, in order", () => {
    const lines = [
      { text: "a", section: null },
      { text: "b", section: "For the sauce" },
      { text: "c", section: "For the sauce" },
      { text: "d", section: undefined },
    ];
    expect(
      sectionsOf(lines).map((group) => [group.section, group.lines.map((l) => l.text)]),
    ).toEqual([
      [null, ["a"]],
      ["For the sauce", ["b", "c"]],
      [null, ["d"]],
    ]);
  });
});
