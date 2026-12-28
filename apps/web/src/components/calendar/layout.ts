// layout.ts: side-by-side placement and heights of events in a day column, and the hours a grid shows (SPEC Section
// 8.4): pure functions so the grid stays simple and the cases (nested, chained, identical times, small hours) are tested.

/** An item to place: a half-open span in any unit (the grid uses minutes from midnight). */
export interface LayoutItem {
  readonly id: string;
  readonly start: number;
  readonly end: number;
}

/** Where an item goes: its column and how many columns its cluster has, so width is `1 / columns`. */
export interface Placement {
  readonly column: number;
  readonly columns: number;
}

/**
 * Places items that overlap next to each other.
 *
 * Items are walked in start order (longer first at equal starts). A cluster is a run of items where each overlaps
 * some earlier item of the run; every item in a cluster shares the cluster's column count, so a chain of three
 * pairwise-overlapping events gets three columns even though the first and the last don't touch. Within a cluster
 * each item takes the first column whose last item has ended, which keeps nested events compact.
 *
 * @param items - The items of one column.
 * @returns A placement per item id.
 */
export function layoutColumns(items: readonly LayoutItem[]): ReadonlyMap<string, Placement> {
  const sorted = [...items].sort(
    (a, b) => a.start - b.start || b.end - a.end || a.id.localeCompare(b.id),
  );
  const placements = new Map<string, Placement>();
  let cluster: { ids: string[]; columnEnds: number[]; end: number } | null = null;
  const flush = () => {
    if (cluster === null) return;
    for (const id of cluster.ids) {
      const placement = placements.get(id);
      if (placement !== undefined) {
        placements.set(id, { column: placement.column, columns: cluster.columnEnds.length });
      }
    }
    cluster = null;
  };
  for (const item of sorted) {
    if (cluster === null || item.start >= cluster.end) {
      flush();
      cluster = { ids: [], columnEnds: [], end: item.end };
    }
    let column = cluster.columnEnds.findIndex((end) => end <= item.start);
    if (column === -1) {
      column = cluster.columnEnds.length;
      cluster.columnEnds.push(item.end);
    } else {
      cluster.columnEnds[column] = item.end;
    }
    cluster.ids.push(item.id);
    cluster.end = Math.max(cluster.end, item.end);
    placements.set(item.id, { column, columns: 0 });
  }
  flush();
  return placements;
}

/** The least time an event's block stands for, so a short one still has room for its title. */
const MIN_EVENT_MINUTES = 30;

/**
 * The least height of an event's block: WCAG 2.2's minimum target (2.5.8 Target Size). Since the week and day views fit
 * the household's hours to the screen (#1333), half an hour can come out shorter, 21 px at 1440×900 (#1504).
 */
export const MIN_EVENT_PIXELS = 24;

/**
 * An event block's height: its minutes, at least half an hour, at the grid's hour height, and never under
 * {@link MIN_EVENT_PIXELS}.
 *
 * @param minutes - How long the event runs within the column.
 * @param hourHeight - The grid's hour height, in pixels.
 * @returns The block's height, in pixels.
 */
export function eventHeight(minutes: number, hourHeight: number): number {
  return Math.max((Math.max(minutes, MIN_EVENT_MINUTES) / 60) * hourHeight, MIN_EVENT_PIXELS);
}

/** The whole hours a grid shows: from the start of `first` to the start of `last`, so `last - first` rows. */
export interface GridHours {
  readonly first: number;
  readonly last: number;
}

/**
 * The hours a grid that fits the screen shows (#1528): the household's, widened to whole hours that take in every
 * timed event shown and the current time, so nothing falls outside the grid once it no longer scrolls through the day.
 * An event counts by the half hour at least that its block stands for, as {@link eventHeight} draws it.
 *
 * @param startHour - The household's first hour (`gridStart`).
 * @param endHour - The household's end hour (`gridEnd`), exclusive.
 * @param spans - The timed events' parts on the days shown, in minutes from midnight, each end exclusive.
 * @param nowMinutes - The current time in minutes from midnight while today is shown, else null.
 * @returns The hours, 0 ≤ first < last ≤ 24.
 */
export function gridHours(
  startHour: number,
  endHour: number,
  spans: readonly { readonly start: number; readonly end: number }[],
  nowMinutes: number | null,
): GridHours {
  let first = Math.max(0, Math.min(startHour, 23));
  let last = Math.min(24, Math.max(endHour, first + 1));
  for (const span of spans) {
    first = Math.min(first, Math.floor(span.start / 60));
    last = Math.max(last, Math.ceil(Math.max(span.end, span.start + MIN_EVENT_MINUTES) / 60));
  }
  if (nowMinutes !== null) {
    // The line's own hour, so a line at 21:00 sits inside the 21:00 row rather than on the grid's bottom edge.
    const hour = Math.floor(nowMinutes / 60);
    first = Math.min(first, hour);
    last = Math.max(last, hour + 1);
  }
  return { first: Math.max(0, first), last: Math.min(24, last) };
}
