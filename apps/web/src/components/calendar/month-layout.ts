// month-layout.ts: where events go in a week row of the month and multi-week grids (SPEC Section 8.4).

// A lane per event, spanning the cells of the days it covers, up to a fixed number of lanes per cell, and a count of
// what didn't fit for each cell's "+N more". A pure function, so the cases are unit-tested.

/** An item to place in a week row: the columns it covers, 0-based, `to` exclusive. */
export interface RowItem {
  readonly key: string;
  readonly from: number;
  readonly to: number;
  /**
   * Breaks ties between items of the same span, before the key: the month view passes the start instant, so the
   * pills of a day read in time order and the same ones fall behind "+N more" every time.
   */
  readonly order?: string;
}

/** Where an item landed: its columns and lane (0 is under the date numbers). */
export interface RowPlacement extends RowItem {
  readonly lane: number;
}

export interface RowLayout {
  readonly placed: readonly RowPlacement[];
  /** Per column, how many items found no lane there. */
  readonly overflow: readonly number[];
}

/** How many lanes a cell shows before "+N more" (SPEC Section 8.4: up to three pills). */
export const MONTH_LANES = 3;

/**
 * How many lanes each week has room for where the month fits its box rather than scrolling (#1332): a week's row is
 * its date line (2rem), its lanes (1.5rem each), and a line for "+N more" (1.5rem), and the weeks share the box below
 * the weekday names; at least one lane, at most {@link MONTH_LANES}, and whatever doesn't fit counts in "+N more".
 *
 * @param available - The box's height less the weekday names', in px.
 * @param weeks - How many weeks the month shows.
 * @param rem - The root font size, in px.
 * @returns The lanes per week.
 */
export function lanesThatFit(available: number, weeks: number, rem: number): number {
  const perWeek = available / Math.max(weeks, 1);
  const lanes = Math.floor((perWeek - 3.5 * rem) / (1.5 * rem));
  return Math.min(MONTH_LANES, Math.max(1, lanes));
}

/**
 * Places a week's items in lanes. Items are walked by first column, then longer first, then by key; each takes the
 * first lane free across all its columns, so a bar spanning several days keeps one lane the whole way. An item
 * that finds no free lane within the limit counts toward every cell it would have covered.
 *
 * @param items - The row's items.
 * @param columns - The row's width, 7 for a week.
 * @param lanes - The lanes shown.
 * @returns The placements and the per-column overflow.
 */
export function layoutRow(items: readonly RowItem[], columns = 7, lanes = MONTH_LANES): RowLayout {
  const sorted = [...items].sort(
    (a, b) =>
      a.from - b.from ||
      b.to - b.from - (a.to - a.from) ||
      (a.order ?? "").localeCompare(b.order ?? "") ||
      a.key.localeCompare(b.key),
  );
  // taken[lane][column]
  const taken: boolean[][] = [];
  const overflow = Array.from({ length: columns }, () => 0);
  const placed: RowPlacement[] = [];
  for (const item of sorted) {
    const from = Math.max(0, item.from);
    const to = Math.min(columns, item.to);
    if (to <= from) continue;
    let lane = 0;
    while (lane < lanes && (taken[lane] ?? []).slice(from, to).some(Boolean)) lane += 1;
    if (lane >= lanes) {
      for (let column = from; column < to; column += 1) {
        overflow[column] = (overflow[column] ?? 0) + 1;
      }
      continue;
    }
    const row = taken[lane] ?? Array.from({ length: columns }, () => false);
    taken[lane] = row;
    for (let column = from; column < to; column += 1) row[column] = true;
    placed.push({ key: item.key, from, to, lane });
  }
  return { placed, overflow };
}
