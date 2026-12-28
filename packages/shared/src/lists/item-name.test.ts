// item-name.test.ts: the name an item shows: its product's when its own text is just a name, and otherwise its text, so
// a range or a note the text holds is never hidden.

import { describe, expect, it } from "vitest";
import { itemName } from "./item-name";

const product = { id: "p", name: "Whole milk" };

describe("itemName", () => {
  it("LST-10: shows the product's name for a text that is just a name", () => {
    expect(itemName({ text: "milk", product })).toBe("Whole milk");
    expect(itemName({ text: "Milk", product })).toBe("Whole milk");
  });

  // #428's review: "2-3 apples, red" and an "eggs, large" from before grocery notes would have lost what they hold.
  it("LST-10: shows the text as typed when it holds a range or a note", () => {
    expect(itemName({ text: "2-3 apples, red", product: { id: "a", name: "apples" } })).toBe(
      "2-3 apples, red",
    );
    expect(itemName({ text: "eggs, large", product: { id: "e", name: "eggs" } })).toBe(
      "eggs, large",
    );
  });

  it("shows the text of an item without a product", () => {
    expect(itemName({ text: "Tent", product: null })).toBe("Tent");
    expect(itemName({ text: "Tent" })).toBe("Tent");
  });
});
