// suggest.test.ts: the suggestions while typing a new item: only checked items, best match first, the most recently
// checked among equals, and nothing for a blank field.

// On a grocery list the products that match, by name or any name that finds them, the amount typed set aside, none
// already on the list; and a put-back for its product's store.

import { Temporal, type ListItem, type Product } from "@app/shared";
import { describe, expect, it } from "vitest";
import { putBackPatch, suggest, suggestProducts } from "./suggest";

let next = 0;
/**
 * An item.
 *
 * @param text - Its text.
 * @param checkedAt - When it was checked, as an instant; unchecked when left out.
 * @returns The item.
 */
function item(text: string, checkedAt?: string): ListItem {
  next += 1;
  return {
    id: `00000000-0000-7000-8000-${String(next).padStart(12, "0")}`,
    listId: "00000000-0000-7000-8000-000000000000",
    text,
    quantity: null,
    unit: null,
    category: null,
    assigneeIds: [],
    checked: checkedAt !== undefined,
    checkedAt: checkedAt === undefined ? null : Temporal.Instant.from(checkedAt),
    sortOrder: next,
    recipeIds: [],
    dueDate: null,
    dueTime: null,
    note: null,
  };
}

const texts = (items: readonly ListItem[]) => items.map((entry) => entry.text);

describe("suggest", () => {
  const items = [
    item("Saffron", "2032-02-01T10:00:00Z"),
    item("Smoked salmon", "2032-02-03T10:00:00Z"),
    item("Salt", "2032-02-02T10:00:00Z"),
    item("Salad leaves"),
  ];

  it("LST-4: offers checked items only, names that start with the text first", () => {
    expect(texts(suggest(items, "sa"))).toEqual(["Salt", "Saffron", "Smoked salmon"]);
  });

  it("ranks a word that starts with the text above a match inside a word, and ignores case and plurals", () => {
    expect(texts(suggest([...items, item("Basmati rice", "2032-02-04T10:00:00Z")], "SAL"))).toEqual(
      ["Salt", "Smoked salmon"],
    );
    expect(texts(suggest([item("Eggs", "2032-02-01T10:00:00Z")], "egg"))).toEqual(["Eggs"]);
  });

  // #428's review: after a product's rename the strip shows the new name, so typing it must find the item.
  it("LST-10: matches the product's name the strip shows, as well as the item's own text", () => {
    const milk = {
      ...item("milk", "2031-03-10T09:00:00Z"),
      product: { id: "p", name: "Whole milk" },
    };
    expect(suggest([milk], "whole")).toEqual([milk]);
    expect(suggest([milk], "milk")).toEqual([milk]);
  });

  it("offers nothing for a blank field, and no more than the limit", () => {
    expect(suggest(items, "  ")).toEqual([]);
    expect(suggest(items, "s", 2)).toHaveLength(2);
  });
});

describe("suggestProducts", () => {
  /**
   * A product.
   *
   * @param id - Its id.
   * @param name - Its name.
   * @param keys - The names that find it.
   * @returns The product.
   */
  const product = (id: string, name: string, keys: string[]): Product => ({
    id,
    name,
    category: null,
    lastBoughtAt: null,
    lastUsedOn: null,
    keys,
  });
  const oat = product("p-oat", "Oat milk", ["oat milk"]);
  const milk = product("p-milk", "Whole milk", ["milk", "whole milk"]);
  const mint = product("p-mint", "Mint", ["mint"]);
  const products = [oat, milk, mint];

  // A merged product's old name finds it ("milk" is Whole milk's), and a word starting with the text comes before a
  // match inside one.
  it("LST-10: offers products by name or any name that finds them, the best match first", () => {
    expect(suggestProducts(products, [], "mil")).toEqual([milk, oat]);
    expect(suggestProducts(products, [], "mi")).toEqual([mint, milk, oat]);
  });

  it("LST-10: sets an amount typed first aside, and offers nothing for a blank field", () => {
    expect(suggestProducts(products, [], "2 l mil")).toEqual([milk, oat]);
    expect(suggestProducts(products, [], "  ")).toEqual([]);
  });

  // A product already on the list, checked or not, isn't offered again: a checked one is offered to put back instead.
  it("LST-10: leaves out products already on the list", () => {
    const listed = {
      ...item("milk", "2031-03-10T09:00:00Z"),
      product: { id: "p-milk", name: "Whole milk" },
    };
    expect(suggestProducts(products, [listed], "mil")).toEqual([oat]);
  });
});

describe("putBackPatch", () => {
  const club = "0190f3a0-0000-7000-8000-00000000c1ab";
  const products: Product[] = [
    {
      id: "p-guac",
      name: "Guacamole",
      category: null,
      storeId: club,
      lastBoughtAt: null,
      lastUsedOn: null,
      keys: [],
    },
    {
      id: "p-salsa",
      name: "Salsa",
      category: null,
      storeId: null,
      lastBoughtAt: null,
      lastUsedOn: null,
      keys: [],
    },
  ];
  const bought = (productId: string | null, storeId: string | null) => ({
    ...item("guac", "2031-03-10T09:00:00Z"),
    product: productId === null ? null : { id: productId, name: "Guacamole" },
    storeId,
  });

  // #657's review: a put-back is an uncheck, which the server never gives the product's store, so the strip sends it.
  it("LST-9: puts an item back for its product's store, over the one it had", () => {
    expect(putBackPatch(bought("p-guac", null), products)).toEqual({
      checked: false,
      storeId: club,
    });
    expect(
      putBackPatch(bought("p-guac", "0190f3a0-0000-7000-8000-000000005409"), products),
    ).toEqual({
      checked: false,
      storeId: club,
    });
  });

  it("LST-9: leaves the item's own store when its product has none, or it has no product", () => {
    expect(putBackPatch(bought("p-salsa", club), products)).toEqual({ checked: false });
    expect(putBackPatch(bought(null, null), products)).toEqual({ checked: false });
    expect(putBackPatch(bought("p-gone", null), products)).toEqual({ checked: false });
  });
});
