// chart-lines.ts: what a budget chart that compares categories draws: every category with figures but those the
// household left out of the charts, and which of them it left out, so the chart can say so.

// BUD-6 (#1820, docs/decisions/1820-chart-leave-out.md). Only the charts that set categories beside each other take
// a category out: the planned-against-actual bars, the where-the-money-went donut, and Home's pace line. The charts of
// the month's totals, the tables, and every figure count every category.

/** A category's place in the charts, as the categories' read gives it. */
export interface ChartCategory {
  readonly id: string;
  readonly inCharts: boolean;
}

/**
 * The ids of the categories left out of the charts.
 *
 * @param categories - The household's categories.
 * @returns The ids left out.
 */
export function leftOutOfCharts(categories: readonly ChartCategory[]): ReadonlySet<string> {
  return new Set(
    categories.filter((category) => !category.inCharts).map((category) => category.id),
  );
}

/**
 * A chart's lines split into those it draws and those the household left out, each in the order given. The caller
 * passes only the lines it would draw (those with figures), so the left-out ones are the ones worth naming.
 *
 * @param lines - The lines, each naming its category.
 * @param leftOut - The categories left out of the charts (`leftOutOfCharts`).
 * @returns The lines drawn and the lines left out.
 */
export function splitForChart<Line extends { readonly categoryId: string }>(
  lines: readonly Line[],
  leftOut: ReadonlySet<string>,
): { readonly drawn: Line[]; readonly leftOut: Line[] } {
  return {
    drawn: lines.filter((line) => !leftOut.has(line.categoryId)),
    leftOut: lines.filter((line) => leftOut.has(line.categoryId)),
  };
}
