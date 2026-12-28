// budget-charts.test.ts: the donut's slices: the largest keep their colour, the rest fold into Other; and no category
// name, whatever it holds, reaches the chart's CSS.

import { splitForChart } from "@app/shared";
import { describe, expect, it } from "vitest";
import { chartCss } from "@/components/ui/chart";
import { donutConfig, foldSlices } from "./budget-charts";

describe("foldSlices", () => {
  it("BUD-6: keeps the five largest and folds the rest, leaving out nothing spent", () => {
    const slices = ["a", "b", "c", "d", "e", "f", "g"].map((name, index) => ({
      name,
      value: 700 - index * 100,
    }));
    expect(foldSlices([...slices, { name: "refunds", value: -50 }], "Other")).toEqual([
      ...slices.slice(0, 5),
      { name: "Other", value: 300 },
    ]);
  });

  it("BUD-6: folds nothing when one more slice would only be Other by itself", () => {
    const six = ["a", "b", "c", "d", "e", "f"].map((name, index) => ({ name, value: 10 - index }));
    expect(foldSlices(six.toReversed(), "Other")).toEqual(six);
  });
});

// Guards #1760: a category's name is typed by any adult, and the donut's series keys are written into a style element,
// so a name that closes the chart's block would style another adult's whole Year page.
describe("the donut's series", () => {
  const NAMES = [
    "q:1}html{outline:3px solid red}y{z",
    "Food{",
    "</style><script>alert(1)</script>",
    `"Quoted" 'and' more`,
    "x:url(https://example.com/leak)",
    "back\\slash",
    "new\nline",
  ];
  const slices = NAMES.map((name, index) => ({ name, value: 100 - index }));
  const colours = ["red", "green", "blue", "cyan", "magenta", "yellow", "black"];
  const config = donutConfig(slices, (_slice, index) => colours[index] ?? "grey");

  it("BUD-6: keys each slice by its place, keeping its name as typed for the label, and its colour", () => {
    expect(Object.keys(config)).toEqual(NAMES.map((_name, index) => `slice-${String(index)}`));
    expect(Object.values(config).map((series) => series.label)).toEqual(NAMES);
    expect(Object.values(config).map((series) => series.color)).toEqual(colours);
  });

  it("writes no name into the chart's CSS: one block per theme of its own custom properties", () => {
    const css = chartCss("chart-v", config) ?? "";
    for (const name of NAMES) expect(css).not.toContain(name);
    expect(css).not.toMatch(/url\(|<\/style|outline/);
    expect(css.match(/\{/g)).toHaveLength(2);
    expect(css.match(/\}/g)).toHaveLength(2);
    const lines = css
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.endsWith("{") && line !== "}");
    expect(lines).toHaveLength(NAMES.length * 2);
    expect(lines.every((line) => /^--color-slice-\d+: [a-z]+;$/.test(line))).toBe(true);
  });
});

describe("chartCss", () => {
  // At the source, so any chart stays safe whatever keys it's handed.
  it("leaves out every series whose key isn't a plain identifier", () => {
    const css =
      chartCss("chart-v", {
        safe_key: { label: "Safe", color: "red" },
        "q:1}html{outline:3px solid red}y{z": { label: "Bad", color: "blue" },
        "a b": { label: "Space", color: "green" },
      }) ?? "";
    expect(css).toContain("--color-safe_key: red;");
    expect(css).not.toMatch(/outline|blue|green/);
    expect(chartCss("chart-v", { "}": { label: "Only bad", color: "red" } })).toBeNull();
  });
});

// #1905: the Month page's Pie folds the month's netted spending as the Year's donut does, after the categories left out
// of the charts are taken away.
describe("the Month page's Pie", () => {
  it("BUD-6: leaves out the left-out and the fully paid back, then keeps the five largest and folds the rest", () => {
    const lines = [
      { categoryId: "rent", kind: "expense" as const, actual: 120_000 },
      // A dinner paid back in full nets to nothing (BUD-10).
      { categoryId: "dining", kind: "expense" as const, actual: 0 },
      ...["a", "b", "c", "d", "e", "f", "g"].map((categoryId, index) => ({
        categoryId,
        kind: "expense" as const,
        actual: 7000 - index * 1000,
      })),
    ];
    const spending = splitForChart(lines, new Set(["rent"]));
    expect(spending.leftOut.map((line) => line.categoryId)).toEqual(["rent"]);
    expect(
      foldSlices(
        spending.drawn.map((line) => ({ name: line.categoryId, value: line.actual })),
        "Other",
      ),
    ).toEqual([
      { name: "a", value: 7000 },
      { name: "b", value: 6000 },
      { name: "c", value: 5000 },
      { name: "d", value: 4000 },
      { name: "e", value: 3000 },
      { name: "Other", value: 3000 },
    ]);
  });
});
