// chart-flows.ts: a budget period's money as a Sankey's nodes and links: each income category into the whole, and the
// whole into each spending category and what's left over, or a shortfall flowing in when spending is more.

// BUD-6 (#1905; docs/decisions/1904-chart-switch.md). Every link is a figure the page shows, so the flows add up: the
// income categories and any shortfall into the whole, and the whole out to spending and any left over. It counts
// every category, the ones left out of the comparing charts too, or the left over wouldn't match the page's. The
// figures are already netted for paybacks (BUD-10), so a fully paid-back expense is zero and has no node.

/** One category's actual for the period, as the month and year figures give it. */
export interface FlowLine {
  readonly categoryId: string;
  readonly kind: "income" | "expense";
  readonly actual: number;
}

/** A Sankey node: an income or spending category, the whole, what's left over, or the shortfall. */
export type FlowNode =
  | { readonly kind: "income" | "expense"; readonly categoryId: string; readonly value: number }
  | { readonly kind: "budget" | "leftOver" | "shortfall"; readonly value: number };

/** A link between two nodes, by their places in `nodes`, in minor units. */
export interface FlowLink {
  readonly source: number;
  readonly target: number;
  readonly value: number;
}

/** A period's flows. */
export interface Flows {
  readonly nodes: FlowNode[];
  readonly links: FlowLink[];
}

/**
 * A period's money as flows. Categories at zero or below have no node, since a flow can't be negative.
 *
 * @param lines - Each category's actual, in the order the page lists them.
 * @returns The nodes (income categories and any shortfall, the whole, then spending categories and any left over, each
 *   group largest first) and their links; no nodes at all when nothing came in and nothing went out.
 */
export function sankeyFlows(lines: readonly FlowLine[]): Flows {
  const positive = (kind: "income" | "expense") =>
    lines
      .filter((line) => line.kind === kind && line.actual > 0)
      .toSorted((a, b) => b.actual - a.actual);
  const income = positive("income");
  const spending = positive("expense");
  const incomeTotal = income.reduce((sum, line) => sum + line.actual, 0);
  const spendingTotal = spending.reduce((sum, line) => sum + line.actual, 0);
  if (incomeTotal === 0 && spendingTotal === 0) return { nodes: [], links: [] };
  const shortfall = Math.max(0, spendingTotal - incomeTotal);
  const leftOver = Math.max(0, incomeTotal - spendingTotal);

  const nodes: FlowNode[] = [
    ...income.map((line) => ({
      kind: "income" as const,
      categoryId: line.categoryId,
      value: line.actual,
    })),
    ...(shortfall > 0 ? [{ kind: "shortfall" as const, value: shortfall }] : []),
  ];
  const sources = nodes.length;
  const whole = nodes.push({ kind: "budget", value: Math.max(incomeTotal, spendingTotal) }) - 1;
  nodes.push(
    ...spending.map((line) => ({
      kind: "expense" as const,
      categoryId: line.categoryId,
      value: line.actual,
    })),
    ...(leftOver > 0 ? [{ kind: "leftOver" as const, value: leftOver }] : []),
  );
  const links: FlowLink[] = [
    ...nodes
      .slice(0, sources)
      .map((node, index) => ({ source: index, target: whole, value: node.value })),
    ...nodes
      .slice(whole + 1)
      .map((node, index) => ({ source: whole, target: whole + 1 + index, value: node.value })),
  ];
  return { nodes, links };
}
