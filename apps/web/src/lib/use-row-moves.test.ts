// use-row-moves.test.ts: how far each row of a reordered list is put back to slide from, and which rows don't slide.

import { describe, expect, it } from "vitest";
import { rowShifts } from "./use-row-moves";

describe("rowShifts", () => {
  it("THM-2: puts a row that moved down back up, and the rows it passed back down", () => {
    // A chore done at the top of three, 40 px rows, moving to the foot: the two below it each move up a row.
    const before = new Map([
      ["bed", 0],
      ["bins", 40],
      ["dishes", 80],
    ]);
    const after = new Map([
      ["bins", 0],
      ["dishes", 40],
      ["bed", 80],
    ]);
    expect(rowShifts(before, after)).toEqual(
      new Map([
        ["bins", 40],
        ["dishes", 40],
        ["bed", -80],
      ]),
    );
  });

  it("THM-2: leaves out rows that stayed, rows new to the list, and rounding", () => {
    const before = new Map([
      ["bed", 0],
      ["bins", 40.2],
      ["gone", 80],
    ]);
    const after = new Map([
      ["bed", 0],
      ["bins", 40],
      ["new", 80],
    ]);
    expect(rowShifts(before, after)).toEqual(new Map());
  });
});
