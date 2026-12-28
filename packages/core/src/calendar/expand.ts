// expand.ts: turns events into the occurrences that fall in a range.

// Recurrence rules run on wall-clock time in the event's zone through ical.js, with floating times, and each wall-clock
// start becomes an instant through Temporal: a weekly 09:00 stays at 09:00 across a DST change, and a time the clocks
// skip moves forward with them. EXDATEs and overrides are applied by original start.

import { Temporal, type MemberColor } from "@app/shared";
import ICAL from "ical.js";
import { originalStartOf, parseOriginalStart } from "./keys";
import type {
  AllDayWhen,
  CalendarRecord,
  EventRecord,
  InstantRange,
  Occurrence,
  OriginalStart,
  TimedWhen,
  When,
} from "./types";

/** What expansion works from. */
export interface ExpandInput {
  /** Single events, series masters, and overrides, in any order. Soft-deleted rows must be left out. */
  readonly events: readonly EventRecord[];
  /** The calendars the events belong to; an event whose calendar is missing is skipped. */
  readonly calendars: ReadonlyMap<string, CalendarRecord>;
  /** The active members' colours; members not here are dropped from occurrences. */
  readonly memberColors: ReadonlyMap<string, MemberColor>;
  /** The household's zone, which decides when an all-day event's days start and end. */
  readonly timeZone: string;
  /**
   * Who a title is for by the keyword rules (CAL-2), or `null` when no rule matches; without it, rules don't apply.
   * Precedence: members chosen by hand, then the rules, then the calendar's default members.
   */
  readonly ruleMembers?: (title: string) => readonly string[] | null;
}

/**
 * A bound on the occurrences one series can yield into a range, so a rule that never ends (or a huge range) can't
 * spin forever. Views ask for a few weeks at a time; the bound is far above a daily rule across a year. Only
 * occurrences that reach into the range count, so a series' age never uses it up.
 */
const MAX_OCCURRENCES_PER_SERIES = 2000;

/**
 * A bound on the occurrences one walk steps through, wherever it starts, so a rule that can't skip ahead (monthly,
 * yearly, a COUNT, a BYMONTH) still stops: about 55 years of a daily rule, and about a tenth of a second of ical.js.
 */
const MAX_WALK_PER_SERIES = 20_000;

/** The frequencies whose periods have one length on the wall clock, in seconds, so a walk can skip whole ones. */
const FIXED_PERIOD_SECONDS: Readonly<Partial<Record<string, number>>> = {
  SECONDLY: 1,
  MINUTELY: 60,
  HOURLY: 3600,
  DAILY: 86_400,
  WEEKLY: 604_800,
};

/**
 * The rule parts a skip keeps the meaning of: ical.js reads them against the time of day and the weekday alone. The
 * others carry state across months (BYMONTH's position, BYMONTHDAY's negative days normalised per month) or need
 * the year (BYWEEKNO, BYYEARDAY, BYSETPOS), so a walk with them starts at DTSTART.
 *
 * NOTE: this list comes from how ical.js 2.2.1's `RecurIterator` keeps its state (`init` and `setup_defaults`,
 * `next_generic`, `next_weekday_by_week`, `increment_month`), not from anything it promises; check it again when
 * ical.js is upgraded. The "skips ahead to the same occurrences as a walk from DTSTART" tests in `expand.test.ts`
 * guard it.
 */
const SKIPPABLE_PARTS = new Set(["BYDAY", "BYHOUR", "BYMINUTE", "BYSECOND"]);

/** A day in seconds, on the wall clock. */
const DAY_SECONDS = 86_400;

/**
 * Expands events into the occurrences that overlap a range, in start order.
 *
 * @param input - The events, their calendars, the members, and the household zone.
 * @param range - The window, half-open: an occurrence counts when it starts before `end` and ends after `start`.
 * @returns The occurrences, each with its original start and effective members.
 */
export function expandOccurrences(input: ExpandInput, range: InstantRange): Occurrence[] {
  const overrides = new Map<string, Map<OriginalStart, EventRecord>>();
  const masters = new Map<string, EventRecord>();
  for (const event of input.events) {
    const series = `${event.calendarId}/${event.uid}`;
    if (event.recurrenceId === null) {
      masters.set(series, event);
      continue;
    }
    const byStart = overrides.get(series) ?? new Map<OriginalStart, EventRecord>();
    byStart.set(event.recurrenceId, event);
    overrides.set(series, byStart);
  }

  const occurrences: Occurrence[] = [];
  const push = (
    event: EventRecord,
    when: When,
    originalStart: OriginalStart,
    eventId: string,
    recurring: boolean,
  ) => {
    const calendar = input.calendars.get(event.calendarId);
    if (calendar === undefined || !overlaps(when, range, input.timeZone)) return;
    occurrences.push(toOccurrence(event, when, originalStart, eventId, recurring, calendar, input));
  };

  for (const event of input.events) {
    const series = `${event.calendarId}/${event.uid}`;
    if (event.recurrenceId !== null) {
      // An override shows itself, at its own time, under the series' id when the master is known.
      const master = masters.get(series);
      push(event, event.when, event.recurrenceId, master?.id ?? event.id, master !== undefined);
      continue;
    }
    if (event.rrule === null) {
      push(event, event.when, originalStartOf(event.when), event.id, false);
      continue;
    }
    const skip = new Set<OriginalStart>([
      ...event.exdates,
      ...(overrides.get(series)?.keys() ?? []),
    ]);
    for (const [when, originalStart] of iterate(event, range, input.timeZone)) {
      if (!skip.has(originalStart)) push(event, when, originalStart, event.id, true);
    }
  }

  return occurrences.sort((a, b) =>
    Temporal.Instant.compare(
      startInstant(a.when, input.timeZone),
      startInstant(b.when, input.timeZone),
    ),
  );
}

/**
 * The occurrences of a series up to the end of the range, with their original starts.
 *
 * The walk starts at DTSTART, or, when the rule allows, a whole number of its periods later just before the range
 * (`walkStart`), so an old series neither walks its whole history on every read nor runs out of steps before today.
 * Occurrences before the range may still be yielded; callers filter them.
 *
 * @param master - The series master, with an `rrule`.
 * @param range - The window; iteration stops at its end.
 * @param timeZone - The household zone, for all-day day boundaries.
 * @param fromStart - Walk from DTSTART whatever the range, for a caller that counts every occurrence before it.
 * @yields Each occurrence's time and key, in rule order.
 */
function* iterate(
  master: EventRecord,
  range: InstantRange,
  timeZone: string,
  fromStart = false,
): Generator<[When, OriginalStart]> {
  const recur = ICAL.Recur.fromString(master.rrule ?? "");
  // UNTIL is checked here against each occurrence rather than by ical.js, which would compare a UTC UNTIL with the
  // floating times the rule runs on.
  const until = recur.until === null ? null : untilOf(recur.until, master.when);
  recur.until = null;
  // Only occurrences that reach into the range count against its bound; the walk's own bound is in `walk`.
  let inRange = 0;
  if (master.when.allDay) {
    const { startDate, endDate } = master.when;
    const { days } = startDate.until(endDate, { largestUnit: "days" });
    // An occurrence starting on this day or before, in the household's days, has ended when the range starts.
    const latest = range.start.toZonedDateTimeISO(timeZone).toPlainDateTime().subtract({ days });
    const from = fromStart
      ? startDate
      : walkStart(recur, startDate.toPlainDateTime(), latest, true).toPlainDate();
    const iterator = recur.iterator(
      ICAL.Time.fromData({ year: from.year, month: from.month, day: from.day, isDate: true }),
    );
    for (const next of walk(iterator)) {
      const date = Temporal.PlainDate.from({ year: next.year, month: next.month, day: next.day });
      if (until !== null && Temporal.PlainDate.compare(date, until as Temporal.PlainDate) > 0) {
        return;
      }
      if (Temporal.Instant.compare(dayStart(date, timeZone), range.end) >= 0) return;
      const when: AllDayWhen = { allDay: true, startDate: date, endDate: date.add({ days }) };
      if (Temporal.Instant.compare(dayStart(when.endDate, timeZone), range.start) > 0) {
        if (inRange === MAX_OCCURRENCES_PER_SERIES) return;
        inRange += 1;
      }
      yield [when, date.toString()];
    }
    return;
  }
  const { start, end, tzid } = master.when;
  const duration = start.until(end);
  const dtstart = start.toZonedDateTimeISO(tzid).toPlainDateTime();
  // On the wall clock in the event's zone, as the rule runs: an occurrence starting by then has about ended when the
  // range starts (the slack for offsets is `walkStart`'s).
  const latest = range.start.toZonedDateTimeISO(tzid).toPlainDateTime().subtract(duration);
  const first = fromStart ? dtstart : walkStart(recur, dtstart, latest, false);
  const iterator = recur.iterator(
    ICAL.Time.fromData({
      year: first.year,
      month: first.month,
      day: first.day,
      hour: first.hour,
      minute: first.minute,
      second: first.second,
      isDate: false,
    }),
  );
  for (const next of walk(iterator)) {
    const wall = Temporal.PlainDateTime.from({
      year: next.year,
      month: next.month,
      day: next.day,
      hour: next.hour,
      minute: next.minute,
      second: next.second,
    });
    // "compatible": a time the clocks skip (01:30 on a spring-forward night) moves forward by the gap, and a time
    // that happens twice (autumn) takes its first, as calendar apps do.
    const occurrenceStart = wall
      .toZonedDateTime(tzid, { disambiguation: "compatible" })
      .toInstant();
    if (
      until !== null &&
      Temporal.Instant.compare(occurrenceStart, until as Temporal.Instant) > 0
    ) {
      return;
    }
    if (Temporal.Instant.compare(occurrenceStart, range.end) >= 0) return;
    const when: TimedWhen = {
      allDay: false,
      start: occurrenceStart,
      end: occurrenceStart.add(duration),
      tzid,
    };
    if (Temporal.Instant.compare(when.end, range.start) > 0) {
      if (inRange === MAX_OCCURRENCES_PER_SERIES) return;
      inRange += 1;
    }
    yield [when, occurrenceStart.toString()];
  }
}

/**
 * The times an ical.js iterator yields, at most `MAX_WALK_PER_SERIES` of them.
 *
 * @param iterator - The iterator.
 * @yields Each wall-clock time, until the rule ends or the bound is reached.
 */
function* walk(iterator: ICAL.RecurIterator): Generator<ICAL.Time> {
  for (let walked = 0; walked < MAX_WALK_PER_SERIES; walked += 1) {
    const next = nextTime(iterator);
    if (next === null) return;
    yield next;
  }
}

/**
 * Where a series' walk can start instead of DTSTART: a whole number of the rule's periods later, far enough before
 * the range that whatever happens near the new start ends before it.
 *
 * Starting ical.js at DTSTART + n periods yields the same series from there on only when the periods have one length on
 * the wall clock (secondly to weekly) and the rule's state doesn't carry across months (`SKIPPABLE_PARTS`); the wall
 * clock is floating, so DST doesn't stretch a day, and the conversion to instants in the event's zone happens after, as
 * for any occurrence. The start moves by whole `step`s, the least common multiple of the period and a day (a week stays
 * a week, every five hours becomes five days), so the new start stays on the series' grid at DTSTART's time of day, and
 * ical.js's BYHOUR, BYMINUTE, and BYSECOND positions start where they did; a weekly rule moves by whole weeks, so WKST
 * and BYDAY's weeks line up. Only the first period can differ from the real series: ical.js yields the new start itself
 * even where a DAILY BYDAY would skip it, and misses that period's times before it. So the new start stays at least two
 * steps (two or more periods) and two days before `latest`: the steps cover that first period, and the days the wall
 * clock against instants (a DST jump, a zone that skipped a day) and the household's zone against UTC for all-day
 * dates. A COUNT counts from DTSTART, so it never skips.
 *
 * @param recur - The rule, without its UNTIL.
 * @param dtstart - DTSTART on the wall clock (midnight for an all-day series).
 * @param latest - The latest wall-clock start of an occurrence that ends before the range.
 * @param allDay - Whether the series is all-day, where sub-daily rules never skip.
 * @returns The wall-clock time to start the walk at: `dtstart`, or a whole number of periods after it.
 */
function walkStart(
  recur: ICAL.Recur,
  dtstart: Temporal.PlainDateTime,
  latest: Temporal.PlainDateTime,
  allDay: boolean,
): Temporal.PlainDateTime {
  const unit = FIXED_PERIOD_SECONDS[recur.freq];
  if (
    unit === undefined ||
    (allDay && unit < DAY_SECONDS) ||
    (recur.count ?? 0) > 0 ||
    Object.keys(recur.parts).some((part) => !SKIPPABLE_PARTS.has(part))
  ) {
    return dtstart;
  }
  const period = unit * recur.interval;
  if (!Number.isSafeInteger(period) || period <= 0) return dtstart;
  const step = (period / gcd(period, DAY_SECONDS)) * DAY_SECONDS;
  const room = dtstart.until(latest.subtract({ days: 2 }), { largestUnit: "seconds" }).seconds;
  const periods = Math.floor(room / step) - 2;
  return periods < 1 ? dtstart : dtstart.add({ seconds: periods * step });
}

/**
 * The greatest common divisor of two positive whole numbers.
 *
 * @param a - One.
 * @param b - The other.
 * @returns Their greatest common divisor.
 */
function gcd(a: number, b: number): number {
  let [x, y] = [a, b];
  while (y !== 0) [x, y] = [y, x % y];
  return x;
}

/**
 * The time of one occurrence of a series, for the `this` and `following` scopes (CAL-4).
 *
 * @param master - The series master, with an `rrule`.
 * @param originalStart - The occurrence's key.
 * @returns Its time, or `null` when the rule never yields that key (or an unreadable key).
 */
export function occurrenceAt(master: EventRecord, originalStart: OriginalStart): When | null {
  const bound = boundAfter(master, originalStart);
  if (bound === null) return null;
  for (const [when, key] of iterate(master, { start: bound, end: bound }, "UTC")) {
    if (key === originalStart) return when;
  }
  return null;
}

/**
 * How many occurrences a series' rule yields before a key, EXDATEs included: what a COUNT has used up by then.
 *
 * @param master - The series master, with an `rrule`.
 * @param originalStart - The key.
 * @returns The count.
 */
export function occurrencesBefore(master: EventRecord, originalStart: OriginalStart): number {
  const bound = boundAfter(master, originalStart);
  if (bound === null) return 0;
  let count = 0;
  // From DTSTART: a skip ahead would leave out the occurrences this counts.
  for (const [, key] of iterate(master, { start: bound, end: bound }, "UTC", true)) {
    if (key === originalStart) break;
    count += 1;
  }
  return count;
}

/**
 * An instant just past a key, so iteration stops right after it. All-day keys are taken as UTC days here, which
 * only bounds the walk; the keys themselves are compared as text.
 *
 * @param master - The series master.
 * @param originalStart - The key.
 * @returns The bound, or `null` for a key that isn't one of this series' kind.
 */
function boundAfter(master: EventRecord, originalStart: OriginalStart): Temporal.Instant | null {
  const key = parseOriginalStart(originalStart, master.when.allDay);
  if (key === null) return null;
  return master.when.allDay
    ? dayStart((key as Temporal.PlainDate).add({ days: 1 }), "UTC")
    : (key as Temporal.Instant).add({ seconds: 1 });
}

/**
 * The next occurrence from an ical.js iterator.
 *
 * @param iterator - The iterator.
 * @returns The next wall-clock time, or `null` when the rule is exhausted (ical.js returns null, whatever its types say).
 */
export function nextTime(iterator: ICAL.RecurIterator): ICAL.Time | null {
  // NOTE: the typings say `next()` always returns a Time; at the end of the rule it returns null.
  const next: unknown = iterator.next();
  return next instanceof ICAL.Time ? next : null;
}

/**
 * The rule's UNTIL as the type the series compares against.
 *
 * @param until - ical.js's parsed UNTIL: a date for an all-day rule, a UTC date-time otherwise.
 * @param when - The master's time, which says which kind the series is.
 * @returns A plain date for an all-day series; an instant for a timed one.
 */
function untilOf(until: ICAL.Time, when: When): Temporal.PlainDate | Temporal.Instant {
  if (when.allDay) {
    return Temporal.PlainDate.from({ year: until.year, month: until.month, day: until.day });
  }
  if (until.isDate) {
    // A date-only UNTIL on a timed series (RFC 5545 allows it): the whole of that day, in the event's zone.
    return Temporal.PlainDate.from({ year: until.year, month: until.month, day: until.day })
      .add({ days: 1 })
      .toZonedDateTime(when.tzid)
      .toInstant();
  }
  return Temporal.Instant.from(
    `${String(until.year).padStart(4, "0")}-${String(until.month).padStart(2, "0")}-${String(until.day).padStart(2, "0")}T${String(until.hour).padStart(2, "0")}:${String(until.minute).padStart(2, "0")}:${String(until.second).padStart(2, "0")}Z`,
  );
}

/**
 * Builds the occurrence, with the effective members and colour (CAL-2).
 *
 * @param event - The row that produced it.
 * @param when - Its time.
 * @param originalStart - Its key.
 * @param eventId - The series' (or single event's) id.
 * @param recurring - Whether it belongs to a series, so the client offers the edit scopes.
 * @param calendar - Its calendar.
 * @param input - What expansion was given.
 * @param input.memberColors - The active members' colours.
 * @param input.ruleMembers - Who a title is for by the keyword rules.
 * @returns The occurrence.
 */
function toOccurrence(
  event: EventRecord,
  when: When,
  originalStart: OriginalStart,
  eventId: string,
  recurring: boolean,
  calendar: CalendarRecord,
  { memberColors, ruleMembers }: Pick<ExpandInput, "memberColors" | "ruleMembers">,
): Occurrence {
  const assigned = event.membersManual
    ? event.memberIds
    : (ruleMembers?.(event.title) ?? calendar.defaultMemberIds);
  const memberIds = assigned.filter((id) => memberColors.has(id));
  const [first] = memberIds;
  return {
    eventId,
    calendarId: event.calendarId,
    sourceEventId: event.id,
    originalStart,
    recurring,
    title: event.title,
    description: event.description,
    location: event.location,
    when,
    memberIds,
    color: first === undefined ? calendar.color : (memberColors.get(first) ?? calendar.color),
    source: event.source,
  };
}

/**
 * Whether an occurrence falls in the range.
 *
 * @param when - Its time.
 * @param range - The window.
 * @param timeZone - The household zone, for all-day day boundaries.
 * @returns True when it starts before the range ends and ends after the range starts.
 */
function overlaps(when: When, range: InstantRange, timeZone: string): boolean {
  return (
    Temporal.Instant.compare(startInstant(when, timeZone), range.end) < 0 &&
    Temporal.Instant.compare(endInstant(when, timeZone), range.start) > 0
  );
}

/**
 * When an occurrence starts, as an instant.
 *
 * @param when - Its time.
 * @param timeZone - The household zone, for all-day events.
 * @returns The instant.
 */
export function startInstant(when: When, timeZone: string): Temporal.Instant {
  return when.allDay ? dayStart(when.startDate, timeZone) : when.start;
}

/**
 * When an occurrence ends, as an instant.
 *
 * @param when - Its time.
 * @param timeZone - The household zone, for all-day events.
 * @returns The instant; for an all-day event, the start of the exclusive end date.
 */
export function endInstant(when: When, timeZone: string): Temporal.Instant {
  return when.allDay ? dayStart(when.endDate, timeZone) : when.end;
}

/**
 * The start of a calendar day in a zone.
 *
 * @param date - The day.
 * @param timeZone - The zone.
 * @returns Its first instant (which may not be midnight, on a day a DST change falls at midnight).
 */
function dayStart(date: Temporal.PlainDate, timeZone: string): Temporal.Instant {
  return date.toZonedDateTime(timeZone).toInstant();
}
