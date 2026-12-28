// chart-left-out.ts: the words a budget chart adds for the categories the household left out of the charts, so its
// summary says what it doesn't draw.

// BUD-6 (#1820, docs/decisions/1820-chart-leave-out.md).

/**
 * The sentence naming the categories a chart left out, the names joined as the locale joins a list ("Rent and
 * Travel"), or null when it left out none.
 *
 * @param names - The names of the categories left out, in the chart's order.
 * @param locale - The household's locale.
 * @param sentence - The message, given the joined names and how many there are (`app.budget.charts.leftOut`).
 * @returns The sentence, or null.
 */
export function leftOutSentence(
  names: readonly string[],
  locale: string,
  sentence: (values: { names: string; count: number }) => string,
): string | null {
  if (names.length === 0) return null;
  const joined = new Intl.ListFormat(locale, { type: "conjunction" }).format(names);
  return sentence({ names: joined, count: names.length });
}

/**
 * A chart's summary with the left-out sentence after it, when there is one.
 *
 * @param summary - What the chart shows.
 * @param leftOut - The left-out sentence (`leftOutSentence`), or null.
 * @returns The summary for screen readers and the caption under the chart.
 */
export function withLeftOut(summary: string, leftOut: string | null): string {
  return leftOut === null ? summary : `${summary} ${leftOut}`;
}
