// line-links.test.ts: a stored recipe line's products after a merge, a delete, or a split, whether it named one or several.

import { describe, expect, it } from "vitest";
import { relinkedLine } from "./line-links";

describe("relinkedLine", () => {
  it("moves a line's one product to another", () => {
    expect(relinkedLine({ text: "eggs", productId: "a" }, "a", ["b"])).toEqual({
      text: "eggs",
      productId: "b",
    });
  });

  it("leaves a line without the product as it is", () => {
    const line = { text: "eggs", productId: "c" };
    expect(relinkedLine(line, "a", ["b"])).toBe(line);
  });

  it("takes the product off for a delete", () => {
    expect(relinkedLine({ productId: "a" }, "a", null)).toEqual({ productId: null });
  });

  it("splits a line naming one product into several, with the split's choice", () => {
    expect(relinkedLine({ productId: "a" }, "a", ["b", "c"], true)).toEqual({
      productId: "b",
      productIds: ["b", "c"],
      either: true,
    });
  });

  it("replaces one of several products in place, keeping the line's own choice", () => {
    expect(
      relinkedLine({ productId: "a", productIds: ["a", "b"], either: true }, "b", ["c"]),
    ).toEqual({ productId: "a", productIds: ["a", "c"], either: true });
  });

  // A merge of one part into another ("salt and sea salt") leaves the line naming one product.
  it("names a product once, and drops the several when one is left", () => {
    expect(relinkedLine({ productId: "a", productIds: ["a", "b"] }, "b", ["a"])).toEqual({
      productId: "a",
    });
  });

  it("drops a deleted product from several", () => {
    expect(relinkedLine({ productId: "a", productIds: ["a", "b", "c"] }, "a", null)).toEqual({
      productId: "b",
      productIds: ["b", "c"],
      either: false,
    });
  });
});
