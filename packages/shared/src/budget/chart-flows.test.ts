// chart-flows.test.ts: a period's money as a Sankey: income into the whole, the whole out to spending and left over,
// a shortfall when spending is more, nothing negative, and netted figures.

import { describe, expect, it } from "vitest";
import { sankeyFlows, type FlowLine } from "./chart-flows";

const line = (categoryId: string, kind: "income" | "expense", actual: number): FlowLine => ({
  categoryId,
  kind,
  actual,
});

describe("sankeyFlows", () => {
  it("BUD-6: flows each income into the whole and the whole out to spending and what's left over", () => {
    const flows = sankeyFlows([
      line("salary", "income", 300_000),
      line("side", "income", 20_000),
      line("food", "expense", 50_000),
      line("rent", "expense", 120_000),
    ]);
    expect(flows.nodes).toEqual([
      { kind: "income", categoryId: "salary", value: 300_000 },
      { kind: "income", categoryId: "side", value: 20_000 },
      { kind: "budget", value: 320_000 },
      { kind: "expense", categoryId: "rent", value: 120_000 },
      { kind: "expense", categoryId: "food", value: 50_000 },
      { kind: "leftOver", value: 150_000 },
    ]);
    expect(flows.links).toEqual([
      { source: 0, target: 2, value: 300_000 },
      { source: 1, target: 2, value: 20_000 },
      { source: 2, target: 3, value: 120_000 },
      { source: 2, target: 4, value: 50_000 },
      { source: 2, target: 5, value: 150_000 },
    ]);
  });

  it("BUD-6: makes up spending past the income with a shortfall flowing in, and leaves nothing over", () => {
    const flows = sankeyFlows([
      line("salary", "income", 100_000),
      line("rent", "expense", 130_000),
    ]);
    expect(flows.nodes.map((node) => node.kind)).toEqual([
      "income",
      "shortfall",
      "budget",
      "expense",
    ]);
    expect(flows.nodes[1]).toEqual({ kind: "shortfall", value: 30_000 });
    expect(flows.links).toEqual([
      { source: 0, target: 2, value: 100_000 },
      { source: 1, target: 2, value: 30_000 },
      { source: 2, target: 3, value: 130_000 },
    ]);
  });

  it("BUD-6: spending with no income is all shortfall", () => {
    const flows = sankeyFlows([line("food", "expense", 4000)]);
    expect(flows.nodes.map((node) => node.kind)).toEqual(["shortfall", "budget", "expense"]);
  });

  it("BUD-6 and BUD-10: leaves out what's at zero or below, as a fully paid-back or refunded category is once netted", () => {
    // Dining 300 with 300 paid back nets to 0, and the payback's income to 0 too; a refund past spending is negative.
    const flows = sankeyFlows([
      line("salary", "income", 100_000),
      line("payback", "income", 0),
      line("dining", "expense", 0),
      line("returns", "expense", -2000),
      line("food", "expense", 8300),
    ]);
    expect(flows.nodes.map((node) => ("categoryId" in node ? node.categoryId : node.kind))).toEqual(
      ["salary", "budget", "food", "leftOver"],
    );
    expect(flows.nodes.at(-1)).toEqual({ kind: "leftOver", value: 91_700 });
  });

  it("BUD-6: has nothing to draw when nothing came in or went out", () => {
    expect(sankeyFlows([line("salary", "income", 0)])).toEqual({ nodes: [], links: [] });
  });
});
