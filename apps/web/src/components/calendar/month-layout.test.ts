// month-layout.test.ts: the month row layout keeps a spanning bar in one lane, fills lanes from the top, and counts
// what didn't fit per cell.

import { describe, expect, it } from "vitest";
import { lanesThatFit, layoutRow } from "./month-layout";

describe("layoutRow", () => {
  it("gives a multi-day bar one lane across its days and stacks single days under it", () => {
    const { placed, overflow } = layoutRow([
      { key: "mon", from: 0, to: 1 },
      { key: "bar", from: 0, to: 3 },
      { key: "tue", from: 1, to: 2 },
      { key: "thu", from: 3, to: 4 },
    ]);
    expect(placed).toEqual([
      { key: "bar", from: 0, to: 3, lane: 0 },
      { key: "mon", from: 0, to: 1, lane: 1 },
      { key: "tue", from: 1, to: 2, lane: 1 },
      { key: "thu", from: 3, to: 4, lane: 0 },
    ]);
    expect(overflow).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it("orders items of the same span by their order, then their key, so the same ones overflow every time", () => {
    const { placed, overflow } = layoutRow([
      { key: "b", from: 2, to: 3, order: "2031-10-08T15:00:00Z" },
      { key: "a", from: 2, to: 3, order: "2031-10-08T11:00:00Z" },
      { key: "d", from: 2, to: 3, order: "2031-10-08T09:00:00Z" },
      { key: "c", from: 2, to: 3, order: "2031-10-08T13:00:00Z" },
    ]);
    expect(placed.map((item) => [item.key, item.lane])).toEqual([
      ["d", 0],
      ["a", 1],
      ["c", 2],
    ]);
    expect(overflow[2]).toBe(1);
  });

  it("counts the items beyond the lanes for each cell they would cover, and clips to the row", () => {
    const items = ["a", "b", "c", "d", "e"].map((key) => ({ key, from: 2, to: 3 }));
    const { placed, overflow } = layoutRow([...items, { key: "wide", from: -2, to: 9 }]);
    expect(placed.map((item) => `${item.key}:${String(item.lane)}`)).toEqual([
      "wide:0",
      "a:1",
      "b:2",
    ]);
    expect(placed[0]).toMatchObject({ from: 0, to: 7 });
    expect(overflow).toEqual([0, 0, 3, 0, 0, 0, 0]);
  });

  it("places nothing for an item outside the row", () => {
    expect(layoutRow([{ key: "x", from: 7, to: 9 }]).placed).toEqual([]);
  });
});

// The month fits its box on a larger screen rather than scrolling (#1332): six weeks at 16 px to the rem.
describe("lanesThatFit", () => {
  it("CAL-8: keeps three lanes where they fit", () => {
    expect(lanesThatFit(900, 6, 16)).toBe(3);
  });

  it("CAL-8: drops to the lanes that fit a shorter box", () => {
    // 1280x800: 593 px under the weekday names is 98 px a week, room for one lane besides the date and "+N more".
    expect(lanesThatFit(593, 6, 16)).toBe(1);
    expect(lanesThatFit(6 * (56 + 48), 6, 16)).toBe(2);
  });

  it("CAL-8: never goes below one lane", () => {
    expect(lanesThatFit(100, 6, 16)).toBe(1);
  });
});
