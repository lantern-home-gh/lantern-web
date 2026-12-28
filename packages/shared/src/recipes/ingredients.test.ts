// ingredients.test.ts: ingredient lines as recipe sites write them, read into quantity, unit, name, and note: fractions
// in every form, ranges, words, the units and their spellings, parentheses, sizes, commas, and headings.

import { describe, expect, it } from "vitest";
import {
  lineProducts,
  parseCountedIngredientLine,
  parseIngredientLine,
  parseIngredientLines,
  readHeading,
} from "./ingredients";
import type { UnitCode } from "./units";

type Row = [
  line: string,
  qty: number | null,
  qtyMax: number | null,
  unit: UnitCode | null,
  name: string,
  note: string | null,
];

const ROWS: Row[] = [
  // Plain quantities and units.
  ["2 cups flour", 2, null, "cup", "flour", null],
  ["1 cup sugar", 1, null, "cup", "sugar", null],
  ["500 g minced beef", 500, null, "g", "minced beef", null],
  ["500g minced beef", 500, null, "g", "minced beef", null],
  ["1 kg potatoes", 1, null, "kg", "potatoes", null],
  ["2 lbs chicken thighs", 2, null, "lb", "chicken thighs", null],
  ["8 oz. cream cheese", 8, null, "oz", "cream cheese", null],
  ["250 ml milk", 250, null, "ml", "milk", null],
  ["1 l stock", 1, null, "l", "stock", null],
  ["1 litre water", 1, null, "l", "water", null],
  ["2 tablespoons olive oil", 2, null, "tbsp", "olive oil", null],
  ["1 Tbsp. honey", 1, null, "tbsp", "honey", null],
  ["1 tbs soy sauce", 1, null, "tbsp", "soy sauce", null],
  ["1 teaspoon salt", 1, null, "tsp", "salt", null],
  ["1/2 tsp. cumin", 0.5, null, "tsp", "cumin", null],
  ["4 fl oz cream", 4, null, "floz", "cream", null],
  ["1 pint stout", 1, null, "pint", "stout", null],
  ["1 quart buttermilk", 1, null, "quart", "buttermilk", null],
  ["1 gallon water", 1, null, "gallon", "water", null],
  ["2 dl cream", 2, null, "dl", "cream", null],
  ["5 cl rum", 5, null, "cl", "rum", null],
  // A capital T is a tablespoon, a small t a teaspoon.
  ["1 T butter", 1, null, "tbsp", "butter", null],
  ["1 t salt", 1, null, "tsp", "salt", null],
  // A lone c is a cup, either case, with or without its dot: the parser once left "c." on the name, making products
  // named "c. chicken broth" (#1330).
  ["4 c. chicken broth", 4, null, "cup", "chicken broth", null],
  ["1 c milk", 1, null, "cup", "milk", null],
  ["2 C. flour", 2, null, "cup", "flour", null],
  ["1 c. sugar, divided", 1, null, "cup", "sugar", "divided"],
  // Fractions, mixed numbers, and decimals in every form.
  ["2½ cups flour", 2.5, null, "cup", "flour", null],
  ["½ cup milk", 0.5, null, "cup", "milk", null],
  ["1 1/2 cups rice", 1.5, null, "cup", "rice", null],
  ["1⁄2 cup oats", 0.5, null, "cup", "oats", null],
  ["¾ cup sugar", 0.75, null, "cup", "sugar", null],
  ["1⅓ cups water", 4 / 3, null, "cup", "water", null],
  ["1.5 kg lamb shoulder", 1.5, null, "kg", "lamb shoulder", null],
  ["1,5 kg potatoes", 1.5, null, "kg", "potatoes", null],
  ["1,000 g flour", 1000, null, "g", "flour", null],
  ["0.25 tsp nutmeg", 0.25, null, "tsp", "nutmeg", null],
  // Mixed numbers joined by a dash or "and", which once lost their fraction or named "and 1/2 cups flour" (#1360).
  ["1-1/2 cups flour", 1.5, null, "cup", "flour", null],
  ["2-1/4 teaspoons yeast", 2.25, null, "tsp", "yeast", null],
  ["1 and 1/2 cups flour", 1.5, null, "cup", "flour", null],
  ["1 & 1/2 cups milk", 1.5, null, "cup", "milk", null],
  ["1-1/2 to 2 cups stock", 1.5, 2, "cup", "stock", null],
  // Ranges.
  ["3-4 cloves garlic, minced", 3, 4, "clove", "garlic", "minced"],
  ["3–4 cloves garlic", 3, 4, "clove", "garlic", null],
  ["2 to 3 tbsp water", 2, 3, "tbsp", "water", null],
  ["1 or 2 chillies", 1, 2, null, "chillies", null],
  ["1/2-1 tsp chilli flakes", 0.5, 1, "tsp", "chilli flakes", null],
  // Words.
  ["a pinch of salt", 1, null, "pinch", "salt", null],
  ["A handful of spinach", 1, null, "handful", "spinach", null],
  ["an onion, diced", 1, null, null, "onion", "diced"],
  ["one lemon", 1, null, null, "lemon", null],
  ["two eggs", 2, null, null, "eggs", null],
  ["twelve prawns", 12, null, null, "prawns", null],
  ["half a lemon", 0.5, null, null, "lemon", null],
  ["half an avocado", 0.5, null, null, "avocado", null],
  ["a dozen eggs", 12, null, null, "eggs", null],
  // Dozens after a number or "half" count as twelves, not a product called "dozen eggs" (#1360).
  ["2 dozen eggs", 24, null, null, "eggs", null],
  ["two dozen eggs", 24, null, null, "eggs", null],
  ["half dozen eggs", 6, null, null, "eggs", null],
  ["half a dozen eggs", 6, null, null, "eggs", null],
  ["a half dozen eggs", 6, null, null, "eggs", null],
  ["a half-dozen eggs", 6, null, null, "eggs", null],
  ["a few sprigs thyme", null, null, null, "a few sprigs thyme", null],
  ["pinch of sugar", 1, null, "pinch", "sugar", null],
  // Count units.
  ["2 cloves garlic", 2, null, "clove", "garlic", null],
  ["1 can chickpeas, drained", 1, null, "can", "chickpeas", "drained"],
  ["2 tins coconut milk", 2, null, "can", "coconut milk", null],
  ["1 bunch coriander", 1, null, "bunch", "coriander", null],
  ["3 sprigs rosemary", 3, null, "sprig", "rosemary", null],
  ["1 head broccoli", 1, null, "head", "broccoli", null],
  ["2 stalks celery", 2, null, "stalk", "celery", null],
  ["4 slices bread", 4, null, "slice", "bread", null],
  ["1 stick butter", 1, null, "stick", "butter", null],
  ["6 sheets filo pastry", 6, null, "sheet", "filo pastry", null],
  ["1 jar pesto", 1, null, "jar", "pesto", null],
  ["2 packages tofu", 2, null, "package", "tofu", null],
  ["1 packet yeast", 1, null, "packet", "yeast", null],
  ["2 boxes pasta", 2, null, "box", "pasta", null],
  ["1 stock cube", 1, null, null, "stock cube", null],
  ["2 cubes ice", 2, null, "cube", "ice", null],
  ["a dash of vinegar", 1, null, "dash", "vinegar", null],
  // A knob once named a product "knob butter".
  ["1 knob butter, for frying", 1, null, "knob", "butter", "for frying"],
  ["2 knobs of ginger", 2, null, "knob", "ginger", null],
  // A multiplier before or after the name is its count, never a product called "x milk" (#1406).
  ["3 x eggs", 3, null, null, "eggs", null],
  ["3x eggs", 3, null, null, "eggs", null],
  ["3× eggs", 3, null, null, "eggs", null],
  ["2 x 28-ounce cans tomatoes", 56, null, "oz", "tomatoes", null],
  ["large eggs x3", 3, null, null, "eggs", "large"],
  ["lemons × 2", 2, null, null, "lemons", null],
  ["2 xl eggs", 2, null, null, "xl eggs", null],
  ["1 x-large egg", 1, null, null, "x-large egg", null],
  ["baking dish 9 x 13", null, null, null, "baking dish 9 x 13", null],
  // Parentheses and sizes go to the note.
  ["2 cups (250 g) flour", 2, null, "cup", "flour", "250 g"],
  // Containers of a given size read as their amount, however the size is written (#1098).
  ["1 (14 oz) can diced tomatoes", 14, null, "oz", "diced tomatoes", null],
  ["2 x 400g tins chopped tomatoes", 800, null, "g", "chopped tomatoes", null],
  // The multiplication sign, as recipe sites and the E2E tests' recipe write it.
  ["2 × 400 g cans chickpeas", 800, null, "g", "chickpeas", null],
  ["1 can crushed tomatoes, 28 ounce", 28, null, "oz", "crushed tomatoes", null],
  ["1 can diced tomatoes, 14 ounce, with juices", 14, null, "oz", "diced tomatoes", "with juices"],
  [
    "2 packages refrigerated cheese tortellini, 9 ounce",
    18,
    null,
    "oz",
    "refrigerated cheese tortellini",
    null,
  ],
  ["1 28-ounce can crushed tomatoes", 28, null, "oz", "crushed tomatoes", null],
  ["2 14.5 oz cans diced tomatoes, drained", 29, null, "oz", "diced tomatoes", "drained"],
  ["3 cans tomatoes (14.5 oz each)", 43.5, null, "oz", "tomatoes", null],
  ["1 can (14 oz/400 g) coconut milk", 14, null, "oz", "coconut milk", null],
  ["1-2 cans (15 oz) black beans, rinsed", 15, 30, "oz", "black beans", "rinsed"],
  ["1 package (8 oz) cream cheese, softened", 8, null, "oz", "cream cheese", "softened"],
  // A container without a size, or with something else beside the size, stays counted.
  ["1 can black beans", 1, null, "can", "black beans", null],
  ["1 can chickpeas, 400 g drained weight", 1, null, "can", "chickpeas", "400 g drained weight"],
  // Only containers: a stick of butter is still a stick.
  ["1 stick (113 g) butter", 1, null, "stick", "butter", "113 g"],
  ["butter (softened)", null, null, null, "butter", "softened"],
  ["2 large eggs", 2, null, null, "eggs", "large"],
  ["1 medium onion, finely chopped", 1, null, null, "onion", "medium, finely chopped"],
  ["2 heaping tbsp cocoa", 2, null, "tbsp", "cocoa", "heaping"],
  ["1 extra-large egg", 1, null, null, "egg", "extra-large"],
  // The cut of meat too, with or without its comma, which once left "boneless" as the name (#1014).
  ["2 boneless, skinless chicken breasts", 2, null, null, "chicken breasts", "boneless, skinless"],
  [
    "1 lb skinless, boneless chicken thighs, cut into strips",
    1,
    null,
    "lb",
    "chicken thighs",
    "skinless, boneless, cut into strips",
  ],
  ["4 bone-in, skin-on chicken thighs", 4, null, null, "chicken thighs", "bone-in, skin-on"],
  ["boneless skinless chicken breasts", null, null, null, "chicken breasts", "boneless, skinless"],
  ["1 large, ripe avocado", 1, null, null, "ripe avocado", "large"],
  // A size word is a whole word: a hyphen once cut "medium-grain rice" to "-grain rice" (#1360). "Medium-sized" is a
  // size, and cuts joined by a hyphen are cuts.
  ["medium-grain rice", null, null, null, "medium-grain rice", null],
  ["small-curd cottage cheese", null, null, null, "small-curd cottage cheese", null],
  ["2 medium-sized onions", 2, null, null, "onions", "medium-sized"],
  ["boneless-skinless chicken thighs", null, null, null, "chicken thighs", "boneless-skinless"],
  // Trailing notes and names without a quantity.
  ["salt and pepper to taste", null, null, null, "salt and pepper", "to taste"],
  ["Salt, to taste", null, null, null, "Salt", "to taste"],
  ["2 tbsp butter, divided", 2, null, "tbsp", "butter", "divided"],
  ["fresh parsley, for serving", null, null, null, "fresh parsley", "for serving"],
  ["1 tsp vanilla (optional)", 1, null, "tsp", "vanilla", "optional"],
  // The amount is for each thing named, which the note keeps (#1014).
  [
    "1/2 teaspoon each kosher salt and black pepper",
    0.5,
    null,
    "tsp",
    "kosher salt and black pepper",
    "each",
  ],
  ["1 tsp each of cumin and coriander", 1, null, "tsp", "cumin and coriander", "each"],
  ["1 cup of milk", 1, null, "cup", "milk", null],
  ["jalapeño", null, null, null, "jalapeño", null],
  ["Can't-miss garnish", null, null, null, "Can't-miss garnish", null],
  // Bullets, dashes, and stray whitespace.
  ["• 2  cups   flour", 2, null, "cup", "flour", null],
  ["- 1 tsp salt", 1, null, "tsp", "salt", null],
  // Nothing to read: the text is the name.
  ["Ice", null, null, null, "Ice", null],
];

describe("parseIngredientLine", () => {
  it.each(ROWS)("MEAL-3: reads %j", (line, qty, qtyMax, unit, name, note) => {
    const ingredient = parseIngredientLine(line);
    expect(ingredient.text).toBe(line);
    if (qty === null) expect(ingredient.qty).toBeNull();
    else expect(ingredient.qty).toBeCloseTo(qty, 5);
    expect(ingredient.qtyMax).toBe(qtyMax);
    expect(ingredient.unit).toBe(unit);
    expect(ingredient.name).toBe(name);
    expect(ingredient.note).toBe(note);
  });
});

describe("parseCountedIngredientLine", () => {
  // Categorizing files a can or jar as canned, which it couldn't see once the size had become the amount (#1360).
  it.each([
    ["1 (28 ounce) can crushed tomatoes", 1, "can", "28 ounce"],
    ["2 x 400g tins tomatoes", 2, "can", "400 g"],
    ["1 can crushed tomatoes, 28 ounce", 1, "can", "28 ounce"],
  ])("keeps %j counted in its container", (line, qty, unit, note) => {
    expect(parseCountedIngredientLine(line)).toMatchObject({ qty, unit, note });
    expect(parseCountedIngredientLine(line).name).toBe(parseIngredientLine(line).name);
  });
});

describe("parseIngredientLines", () => {
  it("MEAL-3: sets each line's section from the heading above it, and skips blank lines", () => {
    const lines = parseIngredientLines([
      "2 cups flour",
      "",
      "For the sauce:",
      "1 can tomatoes",
      "Salt",
      "Topping:",
      "50 g cheese",
    ]);
    expect(lines.map((line) => [line.name, line.section])).toEqual([
      ["flour", null],
      ["tomatoes", "For the sauce"],
      ["Salt", "For the sauce"],
      ["cheese", "Topping"],
    ]);
  });

  it("doesn't take a line with a quantity for a heading", () => {
    expect(readHeading("2 cups flour:")).toBeNull();
    expect(readHeading("For the dough:")).toBe("For the dough");
    expect(readHeading("Flour")).toBeNull();
  });
});

describe("lineProducts", () => {
  it("lists a line's one product", () => {
    expect(lineProducts({ productId: "a" })).toEqual(["a"]);
  });

  it("lists every product of a line naming several (LST-12)", () => {
    expect(lineProducts({ productId: "a", productIds: ["a", "b"] })).toEqual(["a", "b"]);
  });

  it("lists none for a line without a product", () => {
    expect(lineProducts({ productId: null })).toEqual([]);
  });
});

describe("half and half", () => {
  // It's a thing to buy; its first "half" was read as an amount, naming the product "and half".
  it.each(["half and half", "Half & Half", "half-and-half"])("reads %s as a name", (text) => {
    expect(parseIngredientLine(text)).toMatchObject({ qty: null, name: text });
  });

  it("reads an amount of it", () => {
    expect(parseIngredientLine("1 cup half and half")).toMatchObject({
      qty: 1,
      unit: "cup",
      name: "half and half",
    });
  });
});
