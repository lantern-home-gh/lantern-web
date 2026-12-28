// meals.ts: the meal plan as all-day occurrences, for a household that turns its Meals calendar on.

// Nothing is stored for it: each read takes the meals planned in the range, so planning or moving one shows at once,
// and a meal in a hidden slot never does.

import type { MealSlotKind, MemberColor, Temporal } from "@app/shared";
import type { Db } from "../db";
import { fromPlainDate, toPlainDate } from "../db/dates";
import { visibleEntryWhere } from "../meals/plan";
import type { InstantRange, Occurrence } from "./types";

/** The name of the household's one Meals calendar, which setup creates hidden. */
export const MEALS_CALENDAR_NAME = "Meals";

/** What a meal's occurrence needs. */
export interface MealOccurrenceEntry {
  readonly id: string;
  readonly date: Temporal.PlainDate;
  /** The recipe's title, or the text planned. */
  readonly title: string;
  readonly memberIds: readonly string[];
  readonly slot: {
    readonly kind: MealSlotKind;
    readonly name: string | null;
    readonly color: MemberColor;
  };
}

/**
 * One all-day occurrence per planned meal, on its day: titled with the recipe or the text planned, carrying the
 * slot's kind and name for the client to word ("Dinner: Tacos"), in the slot's colour, with the meal's members. Its
 * event id is the meal's id: nothing can be fetched, edited, or deleted behind it.
 *
 * @param entries - The meals, from `loadMealEntries`.
 * @param calendarId - The Meals calendar, which the occurrences belong to.
 * @returns The occurrences, in the meals' order.
 */
export function mealOccurrences(
  entries: readonly MealOccurrenceEntry[],
  calendarId: string,
): Occurrence[] {
  return entries.map((entry) => ({
    eventId: entry.id,
    calendarId,
    sourceEventId: entry.id,
    originalStart: entry.date.toString(),
    recurring: false,
    title: entry.title,
    description: null,
    location: null,
    when: { allDay: true, startDate: entry.date, endDate: entry.date.add({ days: 1 }) },
    memberIds: entry.memberIds,
    color: entry.slot.color,
    source: "meal",
    meal: { slotKind: entry.slot.kind, slotName: entry.slot.name },
  }));
}

/**
 * The meals planned on the days a range touches in the household's zone, in shown slots only (#234's rule, through
 * `visibleEntryWhere`).
 *
 * @param db - The database client.
 * @param range - The instants asked for; the end is exclusive.
 * @param timeZone - The household's zone, which decides the days.
 * @returns The meals by day, then by slot order, then in the order they were added.
 */
export async function loadMealEntries(
  db: Db,
  range: InstantRange,
  timeZone: string,
): Promise<MealOccurrenceEntry[]> {
  const first = range.start.toZonedDateTimeISO(timeZone).toPlainDate();
  // The end is exclusive: the last day is the one holding the millisecond before it.
  const last = range.end.subtract({ milliseconds: 1 }).toZonedDateTimeISO(timeZone).toPlainDate();
  const rows = await db.mealEntry.findMany({
    where: { ...visibleEntryWhere, date: { gte: fromPlainDate(first), lte: fromPlainDate(last) } },
    include: {
      slot: { select: { kind: true, name: true, color: true } },
      recipe: { select: { title: true } },
      members: { select: { memberId: true } },
    },
    orderBy: [{ date: "asc" }, { slot: { sortOrder: "asc" } }, { createdAt: "asc" }],
  });
  return rows.map((row) => ({
    id: row.id,
    date: toPlainDate(row.date),
    title: row.recipe?.title ?? row.freeText ?? "",
    memberIds: row.members.map((member) => member.memberId),
    slot: row.slot,
  }));
}
