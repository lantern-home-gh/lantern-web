// layout.test.ts: the overlap layout for the cases SPEC Section 8.4 implies, event heights, and the hours a grid that
// fits the screen shows.

// Overlap: disjoint events keep the full width, nested events share, a chain shares its whole length, identical times
// sit side by side, and clusters reset.

import { describe, expect, it } from "vitest";
import { MIN_EVENT_PIXELS, eventHeight, gridHours, layoutColumns } from "./layout";

/**
 * A readable view of the placements.
 *
 * @param placements - The result.
 * @returns `id: column/columns` per item, sorted by id.
 */
function show(placements: ReadonlyMap<string, { column: number; columns: number }>): string[] {
  return [...placements.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, p]) => `${id}: ${String(p.column)}/${String(p.columns)}`);
}

describe("layoutColumns", () => {
  it("keeps disjoint events at full width", () => {
    expect(
      show(
        layoutColumns([
          { id: "a", start: 60, end: 120 },
          { id: "b", start: 120, end: 180 },
        ]),
      ),
    ).toEqual(["a: 0/1", "b: 0/1"]);
  });

  it("puts a nested event beside its container", () => {
    expect(
      show(
        layoutColumns([
          { id: "long", start: 60, end: 240 },
          { id: "inner", start: 90, end: 120 },
          { id: "later", start: 150, end: 180 },
        ]),
      ),
    ).toEqual(["inner: 1/2", "later: 1/2", "long: 0/2"]);
  });

  it("gives a chain as many columns as its widest point, across its whole length", () => {
    expect(
      show(
        layoutColumns([
          { id: "a", start: 0, end: 70 },
          { id: "b", start: 60, end: 130 },
          { id: "c", start: 120, end: 190 },
        ]),
      ),
    ).toEqual(["a: 0/2", "b: 1/2", "c: 0/2"]);
  });

  it("places identical times side by side, in a stable order", () => {
    expect(
      show(
        layoutColumns([
          { id: "b", start: 60, end: 120 },
          { id: "a", start: 60, end: 120 },
          { id: "c", start: 60, end: 120 },
        ]),
      ),
    ).toEqual(["a: 0/3", "b: 1/3", "c: 2/3"]);
  });

  it("starts a new cluster after a gap", () => {
    expect(
      show(
        layoutColumns([
          { id: "a", start: 0, end: 60 },
          { id: "b", start: 30, end: 90 },
          { id: "c", start: 200, end: 260 },
        ]),
      ),
    ).toEqual(["a: 0/2", "b: 1/2", "c: 0/1"]);
  });
});

describe("eventHeight", () => {
  // #1504: once the grid fit the household's hours to the screen, half an hour at 1440×900 came out 21 px tall, under
  // WCAG 2.2's 24 px target.
  it("keeps a short event's block at least 24 px tall when the hours are small", () => {
    expect(eventHeight(30, 42)).toBe(MIN_EVENT_PIXELS);
    expect(eventHeight(15, 30)).toBe(24);
  });

  it("gives an event under half an hour half an hour's height", () => {
    expect(eventHeight(10, 80)).toBe(40);
  });

  it("follows the hour height once that is over the minimum", () => {
    expect(eventHeight(60, 42)).toBe(42);
    expect(eventHeight(90, 80)).toBe(120);
  });
});

// #1528: a grid that fits the screen no longer scrolls through the day, so whatever it must show widens its hours.
describe("gridHours", () => {
  it("is the household's hours when everything falls inside them", () => {
    expect(gridHours(7, 21, [{ start: 9 * 60, end: 10 * 60 }], 12 * 60)).toEqual({
      first: 7,
      last: 21,
    });
  });

  it("widens to whole hours for an early or a late event", () => {
    expect(gridHours(7, 21, [{ start: 6 * 60 + 15, end: 6 * 60 + 45 }], null)).toEqual({
      first: 6,
      last: 21,
    });
    expect(gridHours(7, 21, [{ start: 21 * 60, end: 22 * 60 + 30 }], null)).toEqual({
      first: 7,
      last: 23,
    });
  });

  it("counts a short event by the half hour its block stands for", () => {
    // 20:50 for five minutes is drawn to 21:20, past a 21:00 end.
    expect(gridHours(7, 21, [{ start: 20 * 60 + 50, end: 20 * 60 + 55 }], null)).toEqual({
      first: 7,
      last: 22,
    });
  });

  it("keeps the current-time line inside the grid", () => {
    expect(gridHours(7, 21, [], 5 * 60 + 30)).toEqual({ first: 5, last: 21 });
    expect(gridHours(7, 21, [], 21 * 60)).toEqual({ first: 7, last: 22 });
  });

  it("stays within the day for an event that crosses midnight", () => {
    expect(gridHours(7, 21, [{ start: 0, end: 24 * 60 }], null)).toEqual({ first: 0, last: 24 });
  });

  it("shows at least one hour when the household's hours are empty", () => {
    expect(gridHours(9, 9, [], null)).toEqual({ first: 9, last: 10 });
  });
});
