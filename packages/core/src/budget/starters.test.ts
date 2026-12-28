// starters.test.ts: the budget's starter categories: rent or a mortgage starts left out of the charts, and nothing
// else does.

import { describe, expect, it } from "vitest";
import { STARTER_CATEGORIES } from "./starters";

describe("STARTER_CATEGORIES", () => {
  // #1820: the migration finds an existing household's rent or mortgage by this starter's house icon.
  it("BUD-6: starts rent or mortgage, the one with the house icon, left out of the charts, and no other", () => {
    const leftOut = STARTER_CATEGORIES.filter((category) => category.inCharts === false);
    expect(leftOut).toEqual([
      { kind: "expense", name: "Rent or mortgage", emoji: "🏠", icon: "house", inCharts: false },
    ]);
    expect(STARTER_CATEGORIES.filter((category) => category.icon === "house")).toHaveLength(1);
  });
});
