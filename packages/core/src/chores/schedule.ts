// schedule.ts: when a chore falls due, whose turn each time is, and which missed times are still owed, worked out for
// the days a read asks about and never stored.

// A chore's rule is an RRULE from the small subset the chore editor writes, read here with Temporal rather than ical.js:
// on plain dates, with none of a full RRULE's corners (ical.js counts a DTSTART that doesn't match the rule as the first
// occurrence). Times of day are the household's wall clock, so a chore due at 7:30 is due at 7:30 across DST.

import { Temporal } from "@app/shared";
import { ValidationFailedError } from "../errors";

/** RFC 5545's two-letter weekdays, in Temporal's `dayOfWeek` order (Monday is 1). */
const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;

/** The longest INTERVAL a schedule may have: every 99 days, weeks, or months. */
const MAX_INTERVAL = 99;

/**
 * How far back a missed time that rolls over is still owed. A chore missed longer ago is let go, so a forgotten daily
 * chore doesn't pile up for months.
 */
export const ROLLOVER_DAYS = 14;

/** A chore's rule, read: how often, every how many, which days, and the last day it may fall on. */
export type ChoreRule =
  | { readonly freq: "DAILY"; readonly interval: number; readonly until: Temporal.PlainDate | null }
  | {
      readonly freq: "WEEKLY";
      readonly interval: number;
      /** Temporal weekdays (Monday is 1), in order; empty for the start's own weekday. */
      readonly weekdays: readonly number[];
      readonly until: Temporal.PlainDate | null;
    }
  | {
      readonly freq: "MONTHLY";
      readonly interval: number;
      /** The day of the month, 1 to 31 (a month without it is skipped, as RFC 5545 has it), or -1 for the last. */
      readonly monthDay: number | null;
      /** Or the nth weekday: `nth` 1 to 4, or -1 for the last; null for the start's own day of the month. */
      readonly weekday: { readonly nth: number; readonly day: number } | null;
      readonly until: Temporal.PlainDate | null;
    };

/** A chore's schedule as stored (SPEC Section 5). */
export interface ChoreSchedule {
  /** An RRULE without DTSTART, from the subset {@link parseChoreRule} reads; null for a chore done once. */
  readonly rrule: string | null;
  /** The first day it can fall on. */
  readonly startsOn: Temporal.PlainDate;
  /** Its due times on each day it falls on, in order; none for one occurrence a day, untimed. */
  readonly dueTimes: readonly Temporal.PlainTime[];
}

/** An occurrence: a day the chore falls on, and its due time that day, or none. */
export interface ChoreOccurrence {
  readonly date: Temporal.PlainDate;
  readonly time: Temporal.PlainTime | null;
}

/** Who a chore's occurrences go to (CHR-1): its assignees in rotation order, and whether they take turns. */
export interface ChoreTurns {
  readonly rotation: "none" | "round_robin";
  /** In rotation order; empty for "Anyone". */
  readonly assigneeIds: readonly string[];
  /** Where the rotation counts from: the start, or the last change to the assignees. */
  readonly rotationStartedOn: Temporal.PlainDate;
}

/**
 * The 422 every unreadable schedule answers.
 *
 * @param message - What's wrong, in words.
 * @returns The error.
 */
function invalid(message: string): ValidationFailedError {
  return new ValidationFailedError(message, "invalid_schedule");
}

/**
 * Reads a chore's rule, refusing anything outside the subset: daily, weekly on chosen weekdays, or monthly by day of
 * the month or nth weekday, every N, with an optional last day. The editor writes nothing else, so anything else is a
 * client's mistake.
 *
 * @param text - The RRULE, without DTSTART.
 * @returns The rule.
 * @throws ValidationFailedError (`invalid_schedule`) for anything else.
 */
export function parseChoreRule(text: string): ChoreRule {
  const parts = new Map<string, string>();
  for (const part of text.split(";")) {
    const [name, value, ...rest] = part.split("=");
    const key = name?.trim().toUpperCase() ?? "";
    if (value === undefined || rest.length > 0 || key === "" || parts.has(key)) {
      throw invalid("The schedule can't be read.");
    }
    parts.set(key, value.trim().toUpperCase());
  }
  for (const key of parts.keys()) {
    if (!["FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY", "UNTIL"].includes(key)) {
      throw invalid(`A chore's schedule can't use ${key}.`);
    }
  }
  const interval = parts.has("INTERVAL") ? Number(parts.get("INTERVAL")) : 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > MAX_INTERVAL) {
    throw invalid("Repeat every 1 to 99 days, weeks, or months.");
  }
  const until = parts.has("UNTIL") ? untilOf(parts.get("UNTIL") ?? "") : null;
  const byDay = parts.get("BYDAY")?.split(",") ?? [];
  const byMonthDay = parts.get("BYMONTHDAY");
  switch (parts.get("FREQ")) {
    case "DAILY":
      if (byDay.length > 0 || byMonthDay !== undefined) {
        throw invalid("A daily schedule names no days.");
      }
      return { freq: "DAILY", interval, until };
    case "WEEKLY": {
      if (byMonthDay !== undefined) throw invalid("A weekly schedule names weekdays only.");
      const weekdays = byDay.map((day) => {
        const index = (WEEKDAYS as readonly string[]).indexOf(day);
        if (index === -1) throw invalid("A weekly schedule names plain weekdays.");
        return index + 1;
      });
      return {
        freq: "WEEKLY",
        interval,
        weekdays: [...new Set(weekdays)].sort((a, b) => a - b),
        until,
      };
    }
    case "MONTHLY": {
      if (byMonthDay !== undefined && byDay.length > 0) {
        throw invalid("A monthly schedule names a day of the month or a weekday, not both.");
      }
      if (byMonthDay !== undefined) {
        const day = Number(byMonthDay);
        if (!Number.isInteger(day) || (day !== -1 && (day < 1 || day > 31))) {
          throw invalid("A day of the month is 1 to 31, or the last.");
        }
        return { freq: "MONTHLY", interval, monthDay: day, weekday: null, until };
      }
      if (byDay.length === 0) {
        return { freq: "MONTHLY", interval, monthDay: null, weekday: null, until };
      }
      const match =
        byDay.length === 1 ? /^(-1|[1-4])(MO|TU|WE|TH|FR|SA|SU)$/.exec(byDay[0] ?? "") : null;
      if (match === null) throw invalid("A monthly weekday is the first to fourth, or the last.");
      const day = (WEEKDAYS as readonly string[]).indexOf(match[2] ?? "") + 1;
      return {
        freq: "MONTHLY",
        interval,
        monthDay: null,
        weekday: { nth: Number(match[1]), day },
        until,
      };
    }
    default:
      throw invalid("Repeat daily, weekly, or monthly.");
  }
}

/**
 * An UNTIL as a date: `YYYYMMDD`, or a UTC date-time whose date is taken, since a chore's days are dates.
 *
 * @param text - UNTIL's value.
 * @returns The last day the chore may fall on.
 * @throws ValidationFailedError (`invalid_schedule`) for one that isn't a date.
 */
function untilOf(text: string): Temporal.PlainDate {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T\d{6}Z?)?$/.exec(text);
  try {
    if (match === null) throw new RangeError("not a date");
    return Temporal.PlainDate.from(
      { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) },
      { overflow: "reject" },
    );
  } catch {
    throw invalid("The schedule's last day isn't a date.");
  }
}

/**
 * The day of a month an occurrence falls on, if the month has it.
 *
 * @param month - The month.
 * @param rule - The monthly rule.
 * @param start - The schedule's first day, whose day of the month a rule without one takes.
 * @returns The date, or null for a month without it (the 31st of April).
 */
function dayInMonth(
  month: Temporal.PlainYearMonth,
  rule: Extract<ChoreRule, { freq: "MONTHLY" }>,
  start: Temporal.PlainDate,
): Temporal.PlainDate | null {
  if (rule.weekday !== null) {
    const { nth, day } = rule.weekday;
    if (nth === -1) {
      const last = month.toPlainDate({ day: month.daysInMonth });
      return last.subtract({ days: (last.dayOfWeek - day + 7) % 7 });
    }
    const first = month.toPlainDate({ day: 1 });
    const date = first.add({ days: ((day - first.dayOfWeek + 7) % 7) + (nth - 1) * 7 });
    return date.month === first.month ? date : null;
  }
  const wanted = rule.monthDay ?? start.day;
  if (wanted === -1) return month.toPlainDate({ day: month.daysInMonth });
  return wanted <= month.daysInMonth ? month.toPlainDate({ day: wanted }) : null;
}

/**
 * The days a schedule falls on from one day to another, in order.
 *
 * @param schedule - The schedule.
 * @param from - The first day wanted.
 * @param to - The last day wanted.
 * @returns The days, none before the schedule starts or after its last day.
 * @throws ValidationFailedError (`invalid_schedule`) for a rule outside the subset.
 */
export function scheduledDays(
  schedule: ChoreSchedule,
  from: Temporal.PlainDate,
  to: Temporal.PlainDate,
): Temporal.PlainDate[] {
  const start = schedule.startsOn;
  const inRange = (date: Temporal.PlainDate) =>
    Temporal.PlainDate.compare(date, start) >= 0 &&
    Temporal.PlainDate.compare(date, from) >= 0 &&
    Temporal.PlainDate.compare(date, to) <= 0;
  if (schedule.rrule === null) return inRange(start) ? [start] : [];
  const rule = parseChoreRule(schedule.rrule);
  const last =
    rule.until !== null && Temporal.PlainDate.compare(rule.until, to) < 0 ? rule.until : to;
  if (Temporal.PlainDate.compare(last, start) < 0 || Temporal.PlainDate.compare(last, from) < 0) {
    return [];
  }
  // Each kind jumps to the first period that can reach `from`, so a read of next week costs the same in year five.
  const first = Temporal.PlainDate.compare(from, start) > 0 ? from : start;
  const days: Temporal.PlainDate[] = [];
  switch (rule.freq) {
    case "DAILY": {
      const skip = Math.ceil(start.until(first, { largestUnit: "days" }).days / rule.interval);
      for (
        let date = start.add({ days: skip * rule.interval });
        Temporal.PlainDate.compare(date, last) <= 0;
        date = date.add({ days: rule.interval })
      ) {
        days.push(date);
      }
      return days;
    }
    case "WEEKLY": {
      // Weeks run Monday to Sunday, counted from the week the schedule starts in (RFC 5545's default WKST).
      const anchor = start.subtract({ days: start.dayOfWeek - 1 });
      const weekdays = rule.weekdays.length === 0 ? [start.dayOfWeek] : rule.weekdays;
      const weeks = Math.floor(anchor.until(first, { largestUnit: "days" }).days / 7);
      for (
        let monday = anchor.add({ weeks: Math.floor(weeks / rule.interval) * rule.interval });
        Temporal.PlainDate.compare(monday, last) <= 0;
        monday = monday.add({ weeks: rule.interval })
      ) {
        for (const weekday of weekdays) {
          const date = monday.add({ days: weekday - 1 });
          if (inRange(date) && Temporal.PlainDate.compare(date, last) <= 0) days.push(date);
        }
      }
      return days;
    }
    case "MONTHLY": {
      const anchor = start.toPlainYearMonth();
      const { months } = anchor.until(first.toPlainYearMonth(), { largestUnit: "months" });
      for (
        let month = anchor.add({ months: Math.floor(months / rule.interval) * rule.interval });
        Temporal.PlainYearMonth.compare(month, last.toPlainYearMonth()) <= 0;
        month = month.add({ months: rule.interval })
      ) {
        const date = dayInMonth(month, rule, start);
        if (date !== null && inRange(date) && Temporal.PlainDate.compare(date, last) <= 0) {
          days.push(date);
        }
      }
      return days;
    }
  }
}

/**
 * The occurrences from one day to another, in order: each day the schedule falls on, at each of its due times.
 *
 * @param schedule - The schedule.
 * @param from - The first day wanted.
 * @param to - The last day wanted.
 * @returns The occurrences, by day and then by time.
 * @throws ValidationFailedError (`invalid_schedule`) for a rule outside the subset.
 */
export function occurrencesBetween(
  schedule: ChoreSchedule,
  from: Temporal.PlainDate,
  to: Temporal.PlainDate,
): ChoreOccurrence[] {
  const times = schedule.dueTimes.length === 0 ? [null] : schedule.dueTimes;
  return scheduledDays(schedule, from, to).flatMap((date) => times.map((time) => ({ date, time })));
}

/**
 * Orders two occurrences: by day, then by time, an untimed one first.
 *
 * @param a - One occurrence.
 * @param b - The other.
 * @returns Negative, zero, or positive, as `Array.prototype.sort` takes.
 */
export function compareOccurrences(a: ChoreOccurrence, b: ChoreOccurrence): number {
  const byDate = Temporal.PlainDate.compare(a.date, b.date);
  if (byDate !== 0) return byDate;
  if (a.time === null || b.time === null) return a.time === b.time ? 0 : a.time === null ? -1 : 1;
  return Temporal.PlainTime.compare(a.time, b.time);
}

/**
 * Who an occurrence goes to (CHR-1). Without assignees it is anyone's. Without rotation it is every assignee's, each
 * their own. With rotation it is one assignee's: the occurrences are counted, by day and then by time, from the
 * rotation's start, skipped and expired ones included, so the count depends only on the schedule and never on what
 * was done; occurrence n goes to assignee n mod count, and everyone can see whose turn is coming. An occurrence keeps
 * its own count, so a missed one rolled over stays with its original assignee.
 *
 * @param schedule - The schedule.
 * @param turns - The assignees and the rotation.
 * @param occurrence - The occurrence, on or after the rotation's start.
 * @returns The members it goes to: empty for anyone's.
 * @throws ValidationFailedError (`invalid_schedule`) for a rule outside the subset.
 */
export function assigneesFor(
  schedule: ChoreSchedule,
  turns: ChoreTurns,
  occurrence: ChoreOccurrence,
): readonly string[] {
  const { assigneeIds } = turns;
  if (assigneeIds.length === 0 || turns.rotation === "none") return assigneeIds;
  const times = schedule.dueTimes.length === 0 ? 1 : schedule.dueTimes.length;
  const sameDay = occurrencesBetween(schedule, occurrence.date, occurrence.date).filter(
    (other) =>
      Temporal.PlainDate.compare(other.date, turns.rotationStartedOn) >= 0 &&
      compareOccurrences(other, occurrence) < 0,
  ).length;
  const before = daysBefore(schedule, turns.rotationStartedOn, occurrence.date) * times + sameDay;
  return [assigneeIds[before % assigneeIds.length] ?? ""];
}

/** The most schedules {@link daysBefore} remembers; past it, it forgets them all and starts again. */
const COUNT_CACHE_LIMIT = 2048;

/** For each schedule and rotation start, a day and how many scheduled days come before it. */
const dayCounts = new Map<string, { date: Temporal.PlainDate; days: number }>();

/**
 * How many days a schedule falls on from the rotation's start up to the day before `date`, none for a day before the
 * start. Enumerating every occurrence since the start on each call made every read slower each year (#1348), so the
 * count is remembered for the last day asked and the next call counts only the days between, forwards or back, which
 * for a day's or a month's reads is a few days. NOTE: a cache in an otherwise pure module; it holds only counts the
 * schedule determines, so a stale entry can't exist (a changed schedule or restart is a different key).
 *
 * @param schedule - The schedule.
 * @param start - Where the rotation counts from.
 * @param date - The day.
 * @returns The count.
 */
function daysBefore(
  schedule: ChoreSchedule,
  start: Temporal.PlainDate,
  date: Temporal.PlainDate,
): number {
  if (Temporal.PlainDate.compare(date, start) <= 0) return 0;
  const key = `${schedule.rrule ?? ""}|${schedule.startsOn.toString()}|${start.toString()}`;
  const known = dayCounts.get(key) ?? { date: start, days: 0 };
  const order = Temporal.PlainDate.compare(date, known.date);
  const days =
    order === 0
      ? known.days
      : order > 0
        ? known.days + scheduledDays(schedule, known.date, date.subtract({ days: 1 })).length
        : known.days - scheduledDays(schedule, date, known.date.subtract({ days: 1 })).length;
  if (dayCounts.size >= COUNT_CACHE_LIMIT && !dayCounts.has(key)) dayCounts.clear();
  dayCounts.set(key, { date, days });
  return days;
}

/**
 * Whether an occurrence's turn is unknown: a rotating chore's day before its turns last restarted, whose order isn't
 * kept. `assigneesFor` counts nothing before the restart and so names the first assignee for every such day, which
 * readers and completing must not take as the turn (#1348).
 *
 * @param turns - The assignees and the rotation.
 * @param occurrence - The occurrence.
 * @returns `true` for a rotating chore with assignees on a day before `rotationStartedOn`.
 */
export function turnUnknown(turns: ChoreTurns, occurrence: ChoreOccurrence): boolean {
  return (
    turns.rotation === "round_robin" &&
    turns.assigneeIds.length > 0 &&
    Temporal.PlainDate.compare(occurrence.date, turns.rotationStartedOn) < 0
  );
}

/**
 * The occurrences still owed on a day (CHR-4). A chore that rolls over owes its unsettled times from the days before,
 * within {@link ROLLOVER_DAYS} and none before `since`; one that expires owes nothing, its missed times having lapsed.
 * Times earlier the same day aren't owed: they're today's, late.
 *
 * @param schedule - The schedule.
 * @param policy - The chore's missed policy.
 * @param today - The day being read, by the household's clock.
 * @param settled - Whether an occurrence was done or skipped.
 * @param since - The earliest day a time can be owed from: the rotation's start for a rotating chore, since the order
 *   before a change of assignees isn't kept, and the schedule's start otherwise.
 * @returns The owed occurrences, oldest first.
 * @throws ValidationFailedError (`invalid_schedule`) for a rule outside the subset.
 */
export function owedOccurrences(
  schedule: ChoreSchedule,
  policy: "rollover" | "expire",
  today: Temporal.PlainDate,
  settled: (occurrence: ChoreOccurrence) => boolean,
  since: Temporal.PlainDate = schedule.startsOn,
): ChoreOccurrence[] {
  if (policy === "expire") return [];
  const window = today.subtract({ days: ROLLOVER_DAYS });
  const from = Temporal.PlainDate.compare(since, window) > 0 ? since : window;
  return occurrencesBetween(schedule, from, today.subtract({ days: 1 })).filter(
    (occurrence) => !settled(occurrence),
  );
}

/**
 * An occurrence as text, as the API's paths carry it and completions are found by: its date, with its due time for a
 * chore that has them (`2031-03-12` or `2031-03-12T07:30`).
 *
 * @param occurrence - The occurrence.
 * @returns The key.
 */
export function occurrenceKey(occurrence: ChoreOccurrence): string {
  const date = occurrence.date.toString();
  return occurrence.time === null
    ? date
    : `${date}T${occurrence.time.toString({ smallestUnit: "minute" })}`;
}

/**
 * Reads an occurrence key.
 *
 * @param key - From a path: `2031-03-12` or `2031-03-12T07:30`.
 * @returns The occurrence, or null for text that isn't one.
 */
export function parseOccurrenceKey(key: string): ChoreOccurrence | null {
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/.exec(key);
  if (match === null) return null;
  try {
    const date = Temporal.PlainDate.from(match[1] ?? "", { overflow: "reject" });
    const time =
      match[2] === undefined ? null : Temporal.PlainTime.from(match[2], { overflow: "reject" });
    return { date, time };
  } catch {
    return null;
  }
}

/**
 * The household's day at an instant: what "today" is for its chores, cut at its own midnight.
 *
 * @param now - The instant.
 * @param timeZone - The household's zone.
 * @returns The date there.
 */
export function householdDate(now: Temporal.Instant, timeZone: string): Temporal.PlainDate {
  return now.toZonedDateTimeISO(timeZone).toPlainDate();
}
