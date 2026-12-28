// group.test.ts: the Lists screen's layout of a list: category groups in shop order with Other last, the board's
// order kept within each, checked items apart, and a list shown for a store in its order with its items alone.

import { AISLES, type Aisle, type ListItem, type Store } from "@app/shared";
import { describe, expect, it } from "vitest";
import { isForStore, layoutList } from "./group";

let next = 0;
/**
 * An item; only what the layout reads matters.
 *
 * @param text - Its text.
 * @param category - Its aisle, or null for one no keyword filed.
 * @param checked - Whether it is checked.
 * @returns The item, with ids and sort order counting up.
 */
function item(text: string, category: Aisle | null, checked = false): ListItem {
  next += 1;
  return {
    id: `00000000-0000-7000-8000-${String(next).padStart(12, "0")}`,
    listId: "00000000-0000-7000-8000-000000000000",
    text,
    quantity: null,
    unit: null,
    category,
    assigneeIds: [],
    checked,
    checkedAt: null,
    sortOrder: next,
    recipeIds: [],
    dueDate: null,
    dueTime: null,
    note: null,
  };
}

const texts = (items: readonly ListItem[]) => items.map((entry) => entry.text);

const SHOP = "00000000-0000-7000-8000-00000000a001";
const CLUB = "00000000-0000-7000-8000-00000000a002";

/**
 * A store walked household goods first, then produce, then the rest in the default order.
 *
 * @param layout - The categories to put first, with their aisle labels; the rest follow unlabelled.
 * @returns The store.
 */
function store(layout: Store["layout"]): Store {
  return {
    id: SHOP,
    name: "Corner shop",
    sortOrder: 0,
    layout: [
      ...layout,
      ...AISLES.filter((aisle) => !layout.some((entry) => entry.category === aisle)).map(
        (aisle) => ({ category: aisle, aisleLabel: null }),
      ),
    ],
  };
}

describe("layoutList", () => {
  it("LST-2: groups a grocery list's unchecked items by aisle, in shop order, Other last", () => {
    const layout = layoutList("grocery", [
      item("Soap", "household"),
      item("Batteries", null),
      item("Milk", "dairy_eggs"),
      item("Bananas", "produce"),
      item("Thing", "other"),
      item("Eggs", "dairy_eggs"),
    ]);
    expect(layout.groups.map((group) => group.aisle)).toEqual([
      "produce",
      "dairy_eggs",
      "household",
      "other",
    ]);
    // An item no keyword filed joins the Other aisle, in board order.
    expect(texts(layout.groups[3]?.items ?? [])).toEqual(["Batteries", "Thing"]);
    expect(texts(layout.groups[1]?.items ?? [])).toEqual(["Milk", "Eggs"]);
  });

  it("keeps any other list in one run without a heading", () => {
    const layout = layoutList("generic", [item("Mow", null), item("Sweep", "household")]);
    expect(layout.groups).toHaveLength(1);
    expect(layout.groups[0]?.aisle).toBeNull();
    expect(texts(layout.groups[0]?.items ?? [])).toEqual(["Mow", "Sweep"]);
  });

  it("LST-5: sets checked items apart in board order and leaves no empty group", () => {
    const layout = layoutList("grocery", [
      item("Bread", "bakery"),
      item("Apples", "produce", true),
      item("Yogurt", "dairy_eggs", true),
    ]);
    expect(layout.groups.map((group) => group.aisle)).toEqual(["bakery"]);
    expect(texts(layout.checked)).toEqual(["Apples", "Yogurt"]);
    expect(layoutList("generic", [item("Done", null, true)]).groups).toEqual([]);
  });

  it("LST-9: regroups a list shown for a store in that store's order, under its aisle labels", () => {
    const layout = layoutList(
      "grocery",
      [item("Bananas", "produce"), item("Milk", "dairy_eggs"), item("Soap", "household")],
      store([
        { category: "household", aisleLabel: "Aisle 1" },
        { category: "produce", aisleLabel: "Aisle 4" },
      ]),
    );
    expect(layout.groups.map((group) => [group.aisle, group.label])).toEqual([
      ["household", "Aisle 1"],
      ["produce", "Aisle 4"],
      ["dairy_eggs", null],
    ]);
    // Shown for no store, the default order and no labels.
    expect(
      layoutList("grocery", [item("Soap", "household"), item("Kale", "produce")]).groups.map(
        (group) => [group.aisle, group.label],
      ),
    ).toEqual([
      ["produce", null],
      ["household", null],
    ]);
  });

  it("LST-9: shows the store's own items and those for any store, checked ones too, but not another store's", () => {
    const own = { ...item("Paper towels", "household"), storeId: SHOP };
    const other = { ...item("Bulk rice", "pantry"), storeId: CLUB };
    const any = item("Apples", "produce");
    const checked = { ...item("Batteries", "household", true), storeId: CLUB };
    const layout = layoutList("grocery", [own, other, any, checked], store([]));
    expect(layout.groups.flatMap((group) => texts(group.items))).toEqual([
      "Apples",
      "Paper towels",
    ]);
    expect(layout.checked).toEqual([]);
    expect([own, other, any].map((entry) => isForStore(entry, SHOP))).toEqual([true, false, true]);
    // Shown for no store, every item.
    expect(layoutList("grocery", [own, other, any, checked]).checked).toEqual([checked]);
  });

  it("LST-9: keeps an item whose category the store's layout leaves out, after the rest", () => {
    // A layout from a server older than this build's categories: nothing on the list may vanish.
    const shop = {
      ...store([]),
      layout: [{ category: "produce" as const, aisleLabel: "Aisle 2" }],
    };
    const layout = layoutList(
      "grocery",
      [item("Soap", "household"), item("Kale", "produce")],
      shop,
    );
    expect(layout.groups.map((group) => [group.aisle, group.label])).toEqual([
      ["produce", "Aisle 2"],
      ["household", null],
    ]);
  });
});
