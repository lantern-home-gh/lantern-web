// week-view.ts: the Chores screen's week, worked out from each day's read: the view the address asks for, the week
// holding a day, and each member's chores on each of its days, with anyone's in a row of their own.

// Each day's read already puts a rotating chore under whoever's turn it is that day, so the week needs no read of its
// own: it lays out seven day reads side by side (docs/decisions/1283-chores-week.md).

import {
  placeAnyoneDone,
  startOfWeek,
  weekDays,
  type CHORES_VIEWS,
  type ChoreOccurrenceView,
  type Temporal,
} from "@app/shared";

/** The address parameter holding the view: `day` or `week`, or absent for the screen's default. */
export const VIEW_PARAM = "view";

/** The Chores screen's views: one day's columns, or each member's week. */
export type ChoresView = (typeof CHORES_VIEWS)[number];

/**
 * Reads the view from the address.
 *
 * @param value - `?view=`, or null without one.
 * @param fallback - The view without one: the day, or what a display's settings chose (`choresView`).
 * @returns `day` or `week` as named, else the fallback, so a stale or mistyped link opens the default.
 */
export function parseChoresView(value: string | null, fallback: ChoresView = "day"): ChoresView {
  return value === "day" || value === "week" ? value : fallback;
}

/**
 * The household's week holding a day.
 *
 * @param day - Any day.
 * @param weekStart - The household's first day of the week, 0 for Sunday to 6 for Saturday.
 * @returns Its seven days, first to last.
 */
export function weekOf(day: Temporal.PlainDate, weekStart: number): Temporal.PlainDate[] {
  return weekDays(startOfWeek(day, weekStart));
}

/** An occurrence as the week lays it out: who settled it, and how. */
type Occurrence = Pick<ChoreOccurrenceView, "completion">;

/** A day's read as far as the week needs it. */
export interface WeekDayRead<Item extends Occurrence> {
  readonly columns: readonly { readonly memberId: string; readonly occurrences: readonly Item[] }[];
  readonly anyone: readonly Item[];
}

/** One row of the week: a member's, or anyone's, with a cell per day. */
export interface WeekRow<Item> {
  /** The member's id, or null for anyone's. */
  readonly memberId: string | null;
  /** The row's chores on each day of the week, in order; undefined for a day whose read hasn't come. */
  readonly days: readonly (readonly Item[] | undefined)[];
}

/**
 * Lays out a week's day reads as rows: each member who does chores, in the household's order, with their chores on
 * each day, an anyone's chore someone did counting under them as on the day view (#1188); then anyone's, while any day
 * has some left. A member who stops doing chores mid-week keeps their row, empty on the days after.
 *
 * @param reads - Each day's read, in the week's order; undefined while it loads.
 * @param shown - Whether a member's row shows: a display's members and the header's chips.
 * @returns The rows, members first, then anyone's.
 */
export function weekRows<Item extends Occurrence>(
  reads: readonly (WeekDayRead<Item> | undefined)[],
  shown: (memberId: string) => boolean,
): WeekRow<Item>[] {
  const placed = reads.map((read) =>
    read === undefined ? undefined : placeAnyoneDone(read.columns, read.anyone),
  );
  // The household's order, from the first day that has the member: each read lists members in it.
  const memberIds: string[] = [];
  for (const day of placed) {
    for (const column of day?.columns ?? []) {
      if (!memberIds.includes(column.memberId) && shown(column.memberId)) {
        memberIds.push(column.memberId);
      }
    }
  }
  const rows: WeekRow<Item>[] = memberIds.map((memberId) => ({
    memberId,
    days: placed.map((day) =>
      day === undefined
        ? undefined
        : (day.columns.find((column) => column.memberId === memberId)?.occurrences ?? []),
    ),
  }));
  if (placed.some((day) => (day?.anyone.length ?? 0) > 0)) {
    rows.push({ memberId: null, days: placed.map((day) => day?.anyone) });
  }
  return rows;
}
