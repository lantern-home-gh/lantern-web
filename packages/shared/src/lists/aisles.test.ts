// aisles.test.ts: grocery items filed under their aisle: plurals, quantities and units set aside, phrases over single
// words, the household's keywords first (including "no aisle"), and items nothing knows.

import { describe, expect, it } from "vitest";
import type { Aisle } from "../api/lists";
import { normalizeName } from "../recipes/normalize";
import { STARTER_AISLES, STARTER_PHRASES, categorize } from "./aisles";

const NONE = new Map<string, Aisle | null>();

describe("categorize", () => {
  it.each<[string, Aisle | null]>([
    ["bananas", "produce"],
    ["Banana", "produce"],
    ["6 bananas", "produce"],
    ["2 lb apples", "produce"],
    ["jalapeño", "produce"],
    ["Jalapeños", "produce"],
    ["cherry tomatoes", "produce"],
    ["sweet potatoes", "produce"],
    ["red bell pepper", "produce"],
    ["fresh basil", "produce"],
    ["brussels sprouts", "produce"],
    ["2% milk", "dairy_eggs"],
    ["1 gallon milk", "dairy_eggs"],
    ["oat milk", "dairy_eggs"],
    ["a dozen eggs", "dairy_eggs"],
    ["cream cheese", "dairy_eggs"],
    ["Greek yogurt", "dairy_eggs"],
    ["unsalted butter", "dairy_eggs"],
    ["peanut butter", "pantry"],
    ["frozen peas", "frozen"],
    ["peas", "produce"],
    ["ice cream", "frozen"],
    ["fish fingers", "frozen"],
    ["tins of tomatoes", "canned"],
    ["2 cans chickpeas", "canned"],
    ["1 jar pesto", "canned"],
    // A can with its size, however written, is still canned: once its size became the amount, it was produce (#1360).
    ["1 (28 ounce) can crushed tomatoes", "canned"],
    ["2 x 400g tins tomatoes", "canned"],
    ["1 28-ounce can crushed tomatoes", "canned"],
    ["1 can crushed tomatoes, 28 ounce", "canned"],
    ["1 (16 oz) jar salsa", "canned"],
    ["chopped tomatoes", "canned"],
    ["tomato paste", "canned"],
    ["coconut milk", "canned"],
    ["tuna", "canned"],
    ["tuna steaks", "meat_seafood"],
    ["chicken thighs", "meat_seafood"],
    ["chicken stock", "pantry"],
    ["ground beef", "meat_seafood"],
    ["bacon", "meat_seafood"],
    ["prawns", "meat_seafood"],
    ["sliced ham", "deli"],
    ["hummus", "deli"],
    ["sourdough bread", "bakery"],
    ["bagels", "bakery"],
    ["spaghetti", "pantry"],
    ["olive oil", "pantry"],
    ["soy sauce", "pantry"],
    ["flour", "baking_spices"],
    ["brown sugar", "baking_spices"],
    ["kosher salt", "baking_spices"],
    ["black pepper", "baking_spices"],
    ["cereal", "breakfast"],
    ["potato chips", "snacks"],
    ["dark chocolate", "snacks"],
    ["orange juice", "beverages"],
    ["coffee beans", "beverages"],
    ["sparkling water", "beverages"],
    ["dish soap", "household"],
    ["toilet paper", "household"],
    ["toothpaste", "personal_care"],
    ["diapers", "baby"],
    ["dog food", "pets"],
    ["cat litter", "pets"],
    ["birthday candles", null],
    ["", null],
  ])("LST-2: files %j under %s", (text, aisle) => {
    expect(categorize(text, NONE)).toBe(aisle);
  });

  it("LST-2: puts the household's keywords first, a null one meaning no aisle", () => {
    const overrides = new Map<string, Aisle | null>([
      [normalizeName("peanut butter"), "breakfast"],
      [normalizeName("ice"), null],
      [normalizeName("birthday candles"), "household"],
    ]);
    expect(categorize("2 jars peanut butter", overrides)).toBe("breakfast");
    expect(categorize("Ice", overrides)).toBeNull();
    expect(categorize("birthday candle", overrides)).toBe("household");
    expect(categorize("milk", overrides)).toBe("dairy_eggs");
  });
});

describe("STARTER_AISLES", () => {
  it("holds about 300 phrases, none of them twice", () => {
    expect(STARTER_AISLES.size).toBeGreaterThanOrEqual(300);
    expect(STARTER_AISLES.size).toBe(STARTER_PHRASES.length);
  });
});
