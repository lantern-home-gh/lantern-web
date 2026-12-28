// stores-view.test.ts: the Stores page's layout editing (a category moved up or down keeps the others in order and
// stops at the ends; a draft matches the saved layout when only blank labels or spaces differ) and its name checks.

import type { StoreAisle } from "@app/shared";
import { describe, expect, it } from "vitest";
import { moveCategory, sameLayout, storeNameProblem } from "./stores-view";

const layout: StoreAisle[] = [
  { category: "produce", aisleLabel: "Aisle 1" },
  { category: "bakery", aisleLabel: null },
  { category: "dairy_eggs", aisleLabel: "Aisle 5" },
];
const order = (entries: readonly StoreAisle[]) => entries.map((entry) => entry.category);

describe("moveCategory", () => {
  it("LST-9: moves a category up or down by one, keeping the others in order", () => {
    expect(order(moveCategory(layout, 2, -1))).toEqual(["produce", "dairy_eggs", "bakery"]);
    expect(order(moveCategory(layout, 0, 1))).toEqual(["bakery", "produce", "dairy_eggs"]);
  });

  it("leaves the first where it is going up, and the last going down", () => {
    expect(order(moveCategory(layout, 0, -1))).toEqual(order(layout));
    expect(order(moveCategory(layout, 2, 1))).toEqual(order(layout));
  });
});

describe("sameLayout", () => {
  // The Save button is offered only for a real change.
  it("LST-9: reads a blank label as none and ignores spaces around one, but not a change of order or wording", () => {
    const draft = layout.map((entry) => ({ ...entry, aisleLabel: entry.aisleLabel ?? "" }));
    expect(sameLayout(draft, layout)).toBe(true);
    expect(
      sameLayout([{ category: "produce", aisleLabel: " Aisle 1 " }, ...layout.slice(1)], layout),
    ).toBe(true);
    expect(sameLayout(moveCategory(layout, 1, -1), layout)).toBe(false);
    expect(
      sameLayout([{ category: "produce", aisleLabel: "Aisle 2" }, ...layout.slice(1)], layout),
    ).toBe(false);
  });
});

describe("storeNameProblem", () => {
  const stores = [
    { id: "s-1", name: "Fresh Market" },
    { id: "s-2", name: "Corner Shop" },
  ];

  // Add store with a blank name once did nothing, silently (#1405).
  it("LST-9: refuses a blank name", () => {
    expect(storeNameProblem("   ", stores)).toBe("required");
    expect(storeNameProblem("", stores, "s-1")).toBe("required");
  });

  // "fresh market" was once added beside "Fresh Market" (#1405).
  it("LST-9: refuses a name another store has, ignoring case and spaces around it", () => {
    expect(storeNameProblem(" fresh market ", stores)).toBe("taken");
    expect(storeNameProblem("CORNER SHOP", stores, "s-1")).toBe("taken");
    expect(storeNameProblem("Fresh Market Two", stores)).toBeNull();
  });

  it("lets a store keep its own name in another case", () => {
    expect(storeNameProblem("fresh market", stores, "s-1")).toBeNull();
  });
});
