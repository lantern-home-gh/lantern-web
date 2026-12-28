// product-key.test.ts: one key for the same thing to buy, however it was written: with an amount and a unit, with a
// note after a comma or before the name, in another case or number, and nothing for a blank.

import { describe, expect, it } from "vitest";
import { productKey } from "./product-key";

describe("productKey", () => {
  it.each([
    ["2 large eggs", "egg"],
    ["eggs, large", "egg"],
    ["Eggs", "egg"],
    ["1 (14 oz) can chopped tomatoes", "chopped tomato"],
    ["chopped tomatoes, 400 g", "chopped tomato"],
    ["milk, semi-skimmed", "milk"],
    ["2 l Milk", "milk"],
    ["", ""],
  ])("LST-10: %j keys as %j", (text, key) => {
    expect(productKey(text)).toBe(key);
  });

  // The -ies and -ches rules made "veggies" "veggy" and "quiches" "quich", so each became a product of its own (#1378).
  it.each([
    ["veggies", "veggie"],
    ["smoothies", "smoothie"],
    ["hoagies", "hoagie"],
    ["pierogies", "pierogi"],
    ["quiches", "quiche"],
    ["brioches", "brioche"],
    ["ganaches", "ganache"],
  ])("LST-10: %j keys as its singular %j does", (plural, single) => {
    expect(productKey(plural)).toBe(productKey(single));
  });
});
