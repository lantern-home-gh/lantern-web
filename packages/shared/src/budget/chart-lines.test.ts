// chart-lines.test.ts: what a chart that compares budget categories draws: every line but those the household left
// out of the charts, and which those were.

import { describe, expect, it } from "vitest";
import { leftOutOfCharts, splitForChart } from "./chart-lines";

describe("leftOutOfCharts", () => {
  it("BUD-6: names the categories left out of the charts", () => {
    expect([
      ...leftOutOfCharts([
        { id: "rent", inCharts: false },
        { id: "food", inCharts: true },
        { id: "mortgage", inCharts: false },
      ]),
    ]).toEqual(["rent", "mortgage"]);
  });
});

describe("splitForChart", () => {
  // #1820: rent many times any other category made every other bar a sliver.
  it("BUD-6: draws every line but those left out, each in its order", () => {
    const lines = [
      { categoryId: "rent", total: 1500 },
      { categoryId: "food", total: 400 },
      { categoryId: "travel", total: 120 },
    ];
    expect(splitForChart(lines, new Set(["rent"]))).toEqual({
      drawn: [
        { categoryId: "food", total: 400 },
        { categoryId: "travel", total: 120 },
      ],
      leftOut: [{ categoryId: "rent", total: 1500 }],
    });
  });

  it("BUD-6: draws everything when nothing is left out, and nothing when everything is", () => {
    const lines = [{ categoryId: "food" }, { categoryId: "rent" }];
    expect(splitForChart(lines, new Set()).drawn).toEqual(lines);
    expect(splitForChart(lines, new Set(["food", "rent"]))).toEqual({ drawn: [], leftOut: lines });
  });
});
