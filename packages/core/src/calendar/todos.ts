// todos.ts: dated to-dos as occurrences on the household's To-dos calendar, shown by default. Nothing is stored for it:
// each read takes the unchecked to-dos due in the range, so dating, checking, or moving one shows at once.

import { Temporal, type MemberColor } from "@app/shared";
import type { Db } from "../db";
import { fromPlainDate, toPlainDate } from "../db/dates";
import type { InstantRange, Occurrence } from "./types";

/** The name of the household's one To-dos calendar, which setup creates shown. */
export const TODOS_CALENDAR_NAME = "To-dos";

/** How long a timed to-do's block is on the time grid: a to-do has a time, not a length, and a block needs one. */
const TIMED_MINUTES = 30;

/** What a to-do's occurrence needs. */
export interface TodoOccurrenceItem {
  readonly id: string;
  readonly text: string;
  readonly dueDate: Temporal.PlainDate;
  /** `HH:MM` on the household's wall clock, or null for the day. */
  readonly dueTime: string | null;
  /** Everyone it is for, in id order. */
  readonly assigneeIds: readonly string[];
  readonly list: { readonly id: string; readonly color: MemberColor };
}

/**
 * One occurrence per dated to-do: all-day on its day, or a short block at its time on the household's wall clock,
 * ending by that day's midnight; titled with its text, in its list's colour, with everyone it is for as its members,
 * so a member filter finds it under each of them. Its event id is the to-do's id, and `todo.listId` lets the client
 * open its list: nothing can be fetched, edited, or deleted behind it.
 *
 * DST: a time is wall-clock, so 09:00 stays 09:00 either side of a change. A time that doesn't exist that day (in
 * the spring gap) moves on by the gap, and an ambiguous one takes the earlier instant, as an event's does.
 *
 * @param items - The to-dos, from `loadTodoItems`.
 * @param calendarId - The To-dos calendar, which the occurrences belong to.
 * @param range - The instants asked for; a timed to-do outside it is left out.
 * @param timeZone - The household's zone.
 * @returns The occurrences, in the to-dos' order.
 */
export function todoOccurrences(
  items: readonly TodoOccurrenceItem[],
  calendarId: string,
  range: InstantRange,
  timeZone: string,
): Occurrence[] {
  return items.flatMap((item): Occurrence[] => {
    const base = {
      eventId: item.id,
      calendarId,
      sourceEventId: item.id,
      recurring: false,
      title: item.text,
      description: null,
      location: null,
      memberIds: [...item.assigneeIds],
      color: item.list.color,
      source: "todo" as const,
      todo: { listId: item.list.id },
    };
    if (item.dueTime === null) {
      const when = {
        allDay: true,
        startDate: item.dueDate,
        endDate: item.dueDate.add({ days: 1 }),
      } as const;
      return [{ ...base, originalStart: item.dueDate.toString(), when }];
    }
    const start = item.dueDate
      .toZonedDateTime({ timeZone, plainTime: Temporal.PlainTime.from(item.dueTime) })
      .toInstant();
    // The block ends by its day's midnight, so a to-do due at 23:45 stays on its day in every view.
    const dayEnd = item.dueDate.add({ days: 1 }).toZonedDateTime({ timeZone }).toInstant();
    const full = start.add({ minutes: TIMED_MINUTES });
    const end = Temporal.Instant.compare(full, dayEnd) > 0 ? dayEnd : full;
    if (
      Temporal.Instant.compare(end, range.start) <= 0 ||
      Temporal.Instant.compare(start, range.end) >= 0
    ) {
      return [];
    }
    return [
      {
        ...base,
        originalStart: start.toString(),
        when: { allDay: false, start, end, tzid: timeZone },
      },
    ];
  });
}

/**
 * The unchecked to-dos on live to-do lists due on the days a range touches in the household's zone.
 *
 * @param db - The database client.
 * @param range - The instants asked for; the end is exclusive.
 * @param timeZone - The household's zone, which decides the days.
 * @returns The to-dos by day, then time (a day's untimed ones last), then their order on the list.
 */
export async function loadTodoItems(
  db: Db,
  range: InstantRange,
  timeZone: string,
): Promise<TodoOccurrenceItem[]> {
  const first = range.start.toZonedDateTimeISO(timeZone).toPlainDate();
  // The end is exclusive: the last day is the one holding the millisecond before it.
  const last = range.end.subtract({ milliseconds: 1 }).toZonedDateTimeISO(timeZone).toPlainDate();
  const rows = await db.listItem.findMany({
    where: {
      deletedAt: null,
      checked: false,
      dueDate: { gte: fromPlainDate(first), lte: fromPlainDate(last) },
      list: { deletedAt: null, type: "todo" },
    },
    select: {
      id: true,
      text: true,
      dueDate: true,
      dueTime: true,
      assignees: { select: { memberId: true } },
      list: { select: { id: true, color: true } },
    },
    orderBy: [{ dueDate: "asc" }, { dueTime: "asc" }, { sortOrder: "asc" }],
  });
  return rows.flatMap(({ assignees, ...row }) =>
    row.dueDate === null
      ? []
      : [
          {
            ...row,
            dueDate: toPlainDate(row.dueDate),
            assigneeIds: assignees.map((link) => link.memberId).sort(),
          },
        ],
  );
}
