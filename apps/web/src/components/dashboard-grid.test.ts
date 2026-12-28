// dashboard-grid.test.ts: Home's shown cards on the grid: the rows none of them holds closed up, and the reading order
// a phone stacks them in and the page holds them in.

import { layoutCards } from "@app/shared";
import { describe, expect, it } from "vitest";
import { closeEmptyRows, inReadingOrder } from "./dashboard-grid";

/**
 * A card for the grid at a place.
 *
 * @param key - Its name.
 * @param column - Its column.
 * @param row - Its row.
 * @param width - Its width.
 * @param height - Its height.
 * @returns The card.
 */
function at(key: string, column: number, row: number, width = 4, height = 2) {
  return { key, place: { column, row, width, height } };
}

describe("inReadingOrder", () => {
  // DASH-2: a phone stacks the cards by row, top to bottom, then by column, left to right.
  it("DASH-2: orders the cards by row, then by column", () => {
    const cards = [at("c", 9, 1), at("d", 1, 5), at("a", 1, 1), at("b", 5, 1)];
    expect(inReadingOrder(cards).map((card) => card.key)).toEqual(["a", "b", "c", "d"]);
  });

  it("DASH-2: reads the default layout as the old columns' rows", () => {
    const cards = layoutCards(undefined)
      .filter((entry) => entry.visible)
      .map(({ card, ...place }) => ({ key: card, place }));
    expect(inReadingOrder(cards).map((card) => card.key)).toEqual([
      "agenda",
      "meals",
      "grocery",
      "countdowns",
      "chores",
      "todos",
      "photos",
    ]);
  });
});

describe("closeEmptyRows", () => {
  // #1799: a card a person doesn't have (the contributor's meals, a child's budget) leaves its rows empty, which would
  // stand as a hole down Home.
  it("DASH-2: moves cards up past rows no shown card holds, keeping their columns and sizes", () => {
    const closed = closeEmptyRows([
      at("a", 1, 1, 4, 2),
      at("b", 5, 6, 4, 3),
      at("c", 1, 12, 12, 1),
    ]);
    expect(closed.map((card) => card.place)).toEqual([
      { column: 1, row: 1, width: 4, height: 2 },
      { column: 5, row: 3, width: 4, height: 3 },
      { column: 1, row: 6, width: 12, height: 1 },
    ]);
  });

  it("leaves a layout without empty rows as it is, side by side and spanning", () => {
    const cards = [at("a", 1, 1, 4, 6), at("b", 5, 1, 4, 3), at("c", 5, 4, 4, 3)];
    expect(closeEmptyRows(cards)).toEqual(cards);
  });
});
