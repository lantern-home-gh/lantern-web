// products-view.test.ts: the Products page's view.

// Products grouped by category in a shop's order with uncategorized ones under Other, a search by name or by a name
// that finds a product, the other names, a rename's holder, and the words for when a product was last bought and used.

import { Temporal, type Product } from "@app/shared";
import { describe, expect, it } from "vitest";
import { holderOf, otherNames, productDates, productGroups } from "./products-view";

/**
 * A product.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param category - Its category.
 * @param keys - The names that find it.
 * @returns The product.
 */
function product(id: string, name: string, category: Product["category"], keys: string[]): Product {
  return { id, name, category, lastBoughtAt: null, lastUsedOn: null, keys };
}

const milk = product("p1", "Whole milk", "dairy_eggs", ["milk", "whole milk"]);
const onions = product("p2", "Spring onions", "produce", ["scallion", "spring onion"]);
const eggs = product("p3", "Eggs", "dairy_eggs", ["egg"]);
const ice = product("p4", "ice", null, ["ice"]);
const products = [milk, onions, eggs, ice];

describe("productGroups", () => {
  it("LST-10: groups by category in a shop's order, by name within one, with no category under Other", () => {
    expect(
      productGroups(products, "", "en").map((group) => [
        group.category,
        group.products.map((entry) => entry.name),
      ]),
    ).toEqual([
      ["produce", ["Spring onions"]],
      ["dairy_eggs", ["Eggs", "Whole milk"]],
      ["other", ["ice"]],
    ]);
  });

  // A merged product's old name still finds it on the list, so the search finds it by that name too.
  it("LST-10: finds a product by its name or a name that finds it, ignoring case and plurals", () => {
    expect(productGroups(products, "SCALLIONS", "en")).toEqual([
      { category: "produce", products: [onions] },
    ]);
    expect(productGroups(products, "milk", "en")).toEqual([
      { category: "dairy_eggs", products: [milk] },
    ]);
    expect(productGroups(products, "bread", "en")).toEqual([]);
  });
});

describe("otherNames", () => {
  it("lists the names that find a product but its own", () => {
    expect(otherNames(onions)).toEqual(["scallion"]);
    expect(otherNames(eggs)).toEqual([]);
  });
});

describe("holderOf", () => {
  it("LST-10: names the other product a new name already finds, and none for its own or a free name", () => {
    expect(holderOf(products, "Scallions", "p1")).toBe(onions);
    expect(holderOf(products, "whole milk", "p1")).toBeUndefined();
    expect(holderOf(products, "Oat milk", "p1")).toBeUndefined();
    expect(holderOf(products, "!!", "p1")).toBeUndefined();
  });
});

describe("productDates", () => {
  const words = {
    bought: (when: string) => `Bought ${when}`,
    neverBought: "Never bought",
    used: (when: string) => `Used ${when}`,
    neverUsed: "Not in a recipe made yet",
  };
  const today = Temporal.PlainDate.from("2031-03-14");

  // A purchase late in the evening in New York is the next day in UTC; on the household's clock it was yesterday.
  it("LST-10: reads a purchase as a day on the household's clock, and a use as the day it was", () => {
    expect(
      productDates(
        {
          lastBoughtAt: Temporal.Instant.from("2031-03-14T02:30:00Z"),
          lastUsedOn: Temporal.PlainDate.from("2031-03-11"),
        },
        today,
        "America/New_York",
        "en",
        words,
      ),
    ).toBe("Bought yesterday · Used 3 days ago");
  });

  it("says never for either one missing", () => {
    expect(productDates({ lastBoughtAt: null, lastUsedOn: null }, today, "UTC", "en", words)).toBe(
      "Never bought · Not in a recipe made yet",
    );
  });
});
