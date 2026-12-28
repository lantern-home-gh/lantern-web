// proportions-draft.test.ts: a merchant's proportions as rows: percentages read into basis points, checked to add up to
// 100% in categories of one kind, and said in words.

import { describe, expect, it } from "vitest";
import {
  basisPoints,
  partsOfRows,
  proportionsProblem,
  proportionsText,
  rowsOf,
  totalOf,
  type ProportionRow,
} from "./proportions-draft";

const KINDS: Record<string, string> = {
  groceries: "expense",
  shopping: "expense",
  salary: "income",
};
const kindOf = (id: string) => KINDS[id];
const row = (categoryId: string, percent: string, key = categoryId): ProportionRow => ({
  key,
  categoryId,
  percent,
});

describe("the proportions draft", () => {
  it("BUD-9: reads a percentage with two decimals at most, a comma or a point, into basis points", () => {
    expect(basisPoints("80")).toBe(8000);
    expect(basisPoints("33,33")).toBe(3333);
    expect(basisPoints(" 12.5 ")).toBe(1250);
    for (const bad of ["", "0", "100.01", "12.345", "abc", "-5"]) {
      expect(basisPoints(bad)).toBeNull();
    }
  });

  it("BUD-9: takes no rows, or rows of one kind adding up to 100%", () => {
    expect(proportionsProblem([], kindOf)).toBeNull();
    const costco = [row("groceries", "80"), row("shopping", "20")];
    expect(proportionsProblem(costco, kindOf)).toBeNull();
    expect(partsOfRows(costco)).toEqual([
      { categoryId: "groceries", share: 8000 },
      { categoryId: "shopping", share: 2000 },
    ]);
    const thirds = [row("groceries", "33.33"), row("shopping", "33.33"), row("salary", "33.34")];
    expect(totalOf(thirds)).toBe(10_000);
  });

  it("BUD-9: names the first problem: a row without a category or a percentage, a repeat, two kinds, or a total off 100%", () => {
    expect(proportionsProblem([row("", "100")], kindOf)).toBe("category");
    expect(proportionsProblem([row("groceries", "lots")], kindOf)).toBe("percent");
    expect(
      proportionsProblem([row("groceries", "50", "a"), row("groceries", "50", "b")], kindOf),
    ).toBe("repeated");
    expect(proportionsProblem([row("groceries", "50"), row("salary", "50")], kindOf)).toBe(
      "mixed_kinds",
    );
    expect(proportionsProblem([row("groceries", "80"), row("shopping", "10")], kindOf)).toBe(
      "total",
    );
  });

  it("BUD-9: reads a merchant's proportions into rows and says them in words, largest first", () => {
    const parts = [
      { categoryId: "shopping", share: 2000 },
      { categoryId: "groceries", share: 8000 },
    ];
    expect(rowsOf(parts).map((each) => each.percent)).toEqual(["20", "80"]);
    const names: Record<string, string> = { groceries: "Groceries", shopping: "Shopping" };
    expect(proportionsText(parts, (id) => names[id] ?? "", "en-GB")).toBe(
      "80% Groceries · 20% Shopping",
    );
    expect(
      proportionsText(
        [{ categoryId: "groceries", share: 10_000 }],
        (id) => names[id] ?? "",
        "en-GB",
      ),
    ).toBe("Groceries");
    expect(proportionsText([], () => "", "en-GB")).toBe("");
  });
});
