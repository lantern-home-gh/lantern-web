// parse.ts: an iCalendar file into the events Lantern stores: series as one master with override rows keyed by
// RECURRENCE-ID, EXDATEs as original-start keys, times as instants with the zone they recur in.

// Pure: it reads text and returns data.

import { Temporal, isTimeZone } from "@app/shared";
import ICAL from "ical.js";
import { sha256Hex } from "../crypto";
import { assertEventShape } from "../calendar/validate";
import type { OriginalStart, When } from "../calendar/types";
import { FeedError } from "./fetch";
import { notesToText } from "./html-text";

/** One occurrence's key both ways, a plain date and an instant, for a reader that can't tell the series' form. */
export interface OccurrenceKeys {
  readonly date: OriginalStart;
  readonly instant: OriginalStart;
}

export interface ParsedEvent {
  readonly uid: string;
  /** The original start this row overrides, or `null` for a single event or a series' master. */
  readonly recurrenceId: OriginalStart | null;
  /**
   * For an override whose series isn't in the file, the occurrence it replaces keyed both ways, so a reader that holds
   * the series can key it in the series' form (`recurrenceId` has the form the RECURRENCE-ID's own type gives).
   * `null` for every other event.
   */
  readonly lone: OccurrenceKeys | null;
  readonly sequence: number;
  readonly title: string;
  readonly description: string | null;
  readonly location: string | null;
  readonly when: When;
  readonly rrule: string | null;
  readonly exdates: readonly OriginalStart[];
}

export interface ParsedFeed {
  /** The calendar's own name (X-WR-CALNAME), offered as the default when subscribing. */
  readonly name: string | null;
  readonly events: readonly ParsedEvent[];
  /** Components left out: unreadable, cancelled, or without a start. */
  readonly skipped: number;
}

/** The longest title, location, and notes Lantern stores, as its own editor allows. */
const LIMITS = { title: 200, location: 500, description: 4000 } as const;

/**
 * Parses a feed.
 *
 * Times: a TZID that names an IANA zone (iCloud's do) is used as is. Any other TZID (Outlook's "Eastern Standard
 * Time") is resolved through the feed's own VTIMEZONE to an instant, and the event then recurs on the household's
 * wall clock, since Lantern's recurrence runs in IANA zones. UTC times recur in UTC, as RFC 5545 says; floating
 * times are read in the household's zone.
 *
 * Series: a VEVENT with RECURRENCE-ID becomes an override keyed by its original start; a cancelled one becomes an
 * EXDATE on its master instead. An override whose master isn't in the file (an invite to, or an update of, one
 * occurrence, as Outlook sends) keeps its key, in the form its RECURRENCE-ID's type gives, which RFC 5545 makes its
 * series' DTSTART's: the expander shows it on its own, and a series that arrives later takes it in rather than
 * showing that occurrence twice. A rule Lantern can't expand (hourly, or both COUNT and UNTIL) is dropped and the
 * first occurrence kept, rather than the event lost.
 *
 * @param text - The iCalendar file.
 * @param householdZone - The zone floating times are in, and the one events with an unknown TZID recur in.
 * @returns The events, the calendar's name, and how many components were left out.
 * @throws FeedError (`not_calendar`) when the text isn't an iCalendar file.
 */
export function parseFeed(text: string, householdZone: string): ParsedFeed {
  let root: ICAL.Component;
  try {
    root = new ICAL.Component(ICAL.parse(text) as unknown[]);
  } catch {
    throw new FeedError("not_calendar", "The calendar can't be read.");
  }
  if (root.name !== "vcalendar") throw new FeedError("not_calendar", "There is no VCALENDAR.");
  const zones = new Map<string, ICAL.Timezone>();
  for (const component of root.getAllSubcomponents("vtimezone")) {
    const tzid = component.getFirstPropertyValue("tzid");
    if (typeof tzid === "string") zones.set(tzid, new ICAL.Timezone(component));
  }
  const context: Context = { zones, householdZone };

  let skipped = 0;
  const masters = new Map<string, Draft>();
  const overrides: (Draft & Required<Pick<Draft, "recurrence">>)[] = [];
  const cancelled: { uid: string; time: ICAL.Time; tzid: string | null }[] = [];
  for (const vevent of root.getAllSubcomponents("vevent")) {
    const recurrence = vevent.getFirstProperty("recurrence-id");
    const status = String(vevent.getFirstPropertyValue("status") ?? "").toUpperCase();
    if (status === "CANCELLED") {
      const uid = vevent.getFirstPropertyValue("uid");
      const time = recurrence?.getFirstValue();
      if (recurrence !== null && typeof uid === "string" && time instanceof ICAL.Time) {
        cancelled.push({ uid, time, tzid: tzidOf(recurrence) });
      } else {
        skipped += 1;
      }
      continue;
    }
    const draft = readEvent(vevent, context);
    if (draft === null) {
      skipped += 1;
      continue;
    }
    if (recurrence === null) {
      const existing = masters.get(draft.uid);
      // A UID twice: the higher SEQUENCE wins, as in any calendar client.
      if (existing === undefined || draft.sequence >= existing.sequence) {
        masters.set(draft.uid, draft);
      }
    } else {
      const time = recurrence.getFirstValue();
      if (!(time instanceof ICAL.Time)) {
        skipped += 1;
        continue;
      }
      overrides.push({ ...draft, recurrence: { time, tzid: tzidOf(recurrence) } });
    }
  }

  // Cancelled occurrences become EXDATEs on their series.
  for (const { uid, time, tzid } of cancelled) {
    const master = masters.get(uid);
    if (master === undefined) continue;
    master.exdates.push(keyOf(time, tzid, master.when.allDay, context));
  }

  const events: ParsedEvent[] = [];
  for (const master of masters.values()) events.push(finish(master, null));
  for (const override of overrides) {
    const { time, tzid } = override.recurrence;
    const master = masters.get(override.uid);
    const draft = { ...override, rrule: null, exdates: [] };
    if (master === undefined) {
      const lone = occurrenceKeys(time, tzid, context);
      events.push(finish(draft, time.isDate ? lone.date : lone.instant, lone));
      continue;
    }
    events.push(finish(draft, keyOf(time, tzid, master.when.allDay, context)));
  }
  // Two overrides of one occurrence: keep the later one, as with masters.
  const unique = new Map<string, ParsedEvent>();
  for (const event of events) {
    const id = `${event.uid}\u0000${event.recurrenceId ?? ""}`;
    const seen = unique.get(id);
    if (seen === undefined || event.sequence >= seen.sequence) unique.set(id, event);
  }
  const name = root.getFirstPropertyValue("x-wr-calname");
  return {
    name: typeof name === "string" && name.trim() !== "" ? name.trim().slice(0, 80) : null,
    events: [...unique.values()],
    skipped,
  };
}

/** One event cancelled by an iTIP CANCEL (RFC 5546, 3.2.5): the whole event, or one occurrence of a series. */
export interface ParsedCancel {
  readonly uid: string;
  readonly sequence: number;
  /**
   * The occurrence cancelled, keyed both ways, since the CANCEL doesn't say whether its series is all-day: as a plain
   * date, and as an instant. `null` cancels the whole event.
   */
  readonly occurrence: OccurrenceKeys | null;
}

/**
 * Reads the events an iTIP CANCEL names. Its VEVENTs carry the UID, the SEQUENCE, and for one occurrence its
 * RECURRENCE-ID, read through the message's own VTIMEZONEs as parseFeed reads times.
 *
 * @param text - The iCalendar object.
 * @param householdZone - The zone floating times are in.
 * @returns The cancellations; a VEVENT without a UID is left out.
 * @throws FeedError (`not_calendar`) when the text isn't an iCalendar object.
 */
export function parseCancellations(text: string, householdZone: string): ParsedCancel[] {
  let root: ICAL.Component;
  try {
    root = new ICAL.Component(ICAL.parse(text) as unknown[]);
  } catch {
    throw new FeedError("not_calendar", "The calendar can't be read.");
  }
  const zones = new Map<string, ICAL.Timezone>();
  for (const component of root.getAllSubcomponents("vtimezone")) {
    const tzid = component.getFirstPropertyValue("tzid");
    if (typeof tzid === "string") zones.set(tzid, new ICAL.Timezone(component));
  }
  const context: Context = { zones, householdZone };
  return root.getAllSubcomponents("vevent").flatMap((vevent) => {
    const uid = vevent.getFirstPropertyValue("uid");
    if (typeof uid !== "string" || uid === "") return [];
    const sequence = Number(vevent.getFirstPropertyValue("sequence") ?? 0);
    const recurrence = vevent.getFirstProperty("recurrence-id");
    const time = recurrence?.getFirstValue();
    const occurrence =
      recurrence !== null && time instanceof ICAL.Time
        ? occurrenceKeys(time, tzidOf(recurrence), context)
        : null;
    return [{ uid, sequence: Number.isInteger(sequence) ? sequence : 0, occurrence }];
  });
}

interface Context {
  readonly zones: ReadonlyMap<string, ICAL.Timezone>;
  readonly householdZone: string;
}

interface Draft {
  readonly uid: string;
  readonly sequence: number;
  readonly title: string;
  readonly description: string | null;
  readonly location: string | null;
  readonly when: When;
  readonly rrule: string | null;
  readonly exdates: OriginalStart[];
  readonly recurrence?: { readonly time: ICAL.Time; readonly tzid: string | null };
}

/**
 * Reads one VEVENT, or `null` when it has no usable start.
 *
 * @param vevent - The component.
 * @param context - The feed's zones and the household's.
 * @returns The draft.
 */
function readEvent(vevent: ICAL.Component, context: Context): Draft | null {
  const startProperty = vevent.getFirstProperty("dtstart");
  const start = startProperty?.getFirstValue();
  if (startProperty === null || !(start instanceof ICAL.Time)) return null;
  const startTzid = tzidOf(startProperty);
  const endProperty = vevent.getFirstProperty("dtend");
  const endValue = endProperty?.getFirstValue();
  const duration = vevent.getFirstPropertyValue("duration");

  let when: When;
  if (start.isDate) {
    const startDate = plainDateOf(start);
    let endDate =
      endValue instanceof ICAL.Time
        ? plainDateOf(endValue)
        : duration instanceof ICAL.Duration
          ? startDate.add({ days: Math.max(1, Math.round(duration.toSeconds() / 86_400)) })
          : startDate.add({ days: 1 });
    if (Temporal.PlainDate.compare(endDate, startDate) <= 0) endDate = startDate.add({ days: 1 });
    when = { allDay: true, startDate, endDate };
  } else {
    const begins = instantOf(start, startTzid, context);
    let end =
      endValue instanceof ICAL.Time && endProperty !== null
        ? instantOf(endValue, tzidOf(endProperty), context).instant
        : duration instanceof ICAL.Duration
          ? begins.instant.add({ seconds: duration.toSeconds() })
          : begins.instant;
    // RFC 5545 gives an event with no end and no duration no length; Lantern's events need one, so it gets a minute.
    if (Temporal.Instant.compare(end, begins.instant) <= 0) {
      end = begins.instant.add({ minutes: 1 });
    }
    when = { allDay: false, start: begins.instant, end, tzid: begins.zone };
  }

  const recur = vevent.getFirstPropertyValue("rrule");
  let rrule = recur instanceof ICAL.Recur ? recur.toString() : null;
  const exdates: OriginalStart[] = [];
  for (const property of vevent.getAllProperties("exdate")) {
    const tzid = tzidOf(property);
    for (const value of property.getValues()) {
      if (value instanceof ICAL.Time) exdates.push(keyOf(value, tzid, when.allDay, context));
    }
  }
  try {
    assertEventShape({ when, rrule, recurrenceId: null, exdates });
  } catch {
    // Usually a rule Lantern can't expand: keep the first occurrence rather than lose the event.
    rrule = null;
    try {
      assertEventShape({ when, rrule, recurrenceId: null, exdates: [] });
    } catch {
      return null;
    }
  }

  const text = (name: string, limit: number): string | null => {
    const value = vevent.getFirstPropertyValue(name);
    return typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, limit) : null;
  };
  // Notes as text: Google's are HTML when written in its rich-text editor. Limited after converting, since tags
  // and entities don't count against what Lantern stores.
  const notes = (): string | null => {
    const value = vevent.getFirstPropertyValue("description");
    if (typeof value !== "string") return null;
    const plain = notesToText(value).trim();
    return plain === "" ? null : plain.slice(0, LIMITS.description);
  };
  const uidValue = vevent.getFirstPropertyValue("uid");
  const title = text("summary", LIMITS.title) ?? "Untitled";
  // A UID is required by RFC 5545 but not always present; one made from the event's own fields stays the same
  // from one sync to the next, so the event isn't deleted and re-created each time.
  const uid =
    typeof uidValue === "string" && uidValue.trim() !== ""
      ? uidValue.trim()
      : `lantern-${sha256Hex(`${title}\u0000${start.toString()}`).slice(0, 32)}`;
  const sequence = Number(vevent.getFirstPropertyValue("sequence") ?? 0);
  return {
    uid,
    sequence: Number.isFinite(sequence) ? sequence : 0,
    title,
    description: notes(),
    location: text("location", LIMITS.location),
    when,
    rrule,
    exdates: rrule === null ? [] : exdates,
  };
}

/**
 * The finished event.
 *
 * @param draft - The draft.
 * @param recurrenceId - Its key, for an override.
 * @param lone - Its occurrence both ways, for an override whose series isn't in the file.
 * @returns The event.
 */
function finish(
  draft: Draft,
  recurrenceId: OriginalStart | null,
  lone: OccurrenceKeys | null = null,
): ParsedEvent {
  return {
    uid: draft.uid,
    recurrenceId,
    lone,
    sequence: draft.sequence,
    title: draft.title,
    description: draft.description,
    location: draft.location,
    when: draft.when,
    rrule: recurrenceId === null ? draft.rrule : null,
    exdates: recurrenceId === null ? [...new Set(draft.exdates)] : [],
  };
}

/**
 * A property's TZID parameter.
 *
 * @param property - The property.
 * @returns The TZID, or `null`.
 */
function tzidOf(property: ICAL.Property): string | null {
  const tzid = property.getParameter("tzid");
  return typeof tzid === "string" && tzid !== "" ? tzid : null;
}

/**
 * An ical.js date as a plain date.
 *
 * @param time - The date.
 * @returns It.
 */
function plainDateOf(time: ICAL.Time): Temporal.PlainDate {
  return Temporal.PlainDate.from({ year: time.year, month: time.month, day: time.day });
}

/**
 * The IANA zone a TZID names, if any: as given, or the Area/City at the end of a Mozilla-style path.
 *
 * @param tzid - The TZID.
 * @returns The zone, or `null`.
 */
function ianaOf(tzid: string): string | null {
  // A TZID longer than any real path isn't scanned: the pattern below backtracks across a long run of letters (#1369).
  if (tzid.length > 100) return null;
  if (isTimeZone(tzid)) return tzid;
  const tail = /([A-Za-z_]+\/[A-Za-z_+-]+(?:\/[A-Za-z_+-]+)?)$/.exec(tzid)?.[1];
  return tail !== undefined && isTimeZone(tail) ? tail : null;
}

/**
 * A date-time as an instant, with the zone it recurs in.
 *
 * @param time - The value.
 * @param tzid - Its TZID parameter.
 * @param context - The feed's zones and the household's.
 * @returns The instant and the zone.
 */
function instantOf(
  time: ICAL.Time,
  tzid: string | null,
  context: Context,
): { instant: Temporal.Instant; zone: string } {
  const wall = Temporal.PlainDateTime.from({
    year: time.year,
    month: time.month,
    day: time.day,
    hour: time.hour,
    minute: time.minute,
    second: Math.min(time.second, 59),
  });
  if (time.zone === ICAL.Timezone.utcTimezone) {
    return { instant: wall.toZonedDateTime("UTC").toInstant(), zone: "UTC" };
  }
  if (tzid !== null) {
    const iana = ianaOf(tzid);
    if (iana !== null) return { instant: wall.toZonedDateTime(iana).toInstant(), zone: iana };
    const definition = context.zones.get(tzid);
    if (definition !== undefined) {
      const zoned = time.clone();
      zoned.zone = definition;
      return {
        instant: Temporal.Instant.fromEpochMilliseconds(zoned.toUnixTime() * 1000),
        zone: context.householdZone,
      };
    }
  }
  return {
    instant: wall.toZonedDateTime(context.householdZone).toInstant(),
    zone: context.householdZone,
  };
}

/**
 * A RECURRENCE-ID keyed both ways, for when the series isn't at hand to say which form its keys take.
 *
 * @param time - The value.
 * @param tzid - Its TZID parameter.
 * @param context - The file's zones and the household's.
 * @returns The plain date and the instant.
 */
function occurrenceKeys(time: ICAL.Time, tzid: string | null, context: Context): OccurrenceKeys {
  return { date: keyOf(time, tzid, true, context), instant: keyOf(time, tzid, false, context) };
}

/**
 * The key naming one occurrence (an EXDATE or a RECURRENCE-ID), in the form Lantern's engine uses: a plain date
 * for an all-day series, a UTC instant otherwise.
 *
 * @param time - The value.
 * @param tzid - Its TZID parameter.
 * @param allDay - Whether the series is all-day.
 * @param context - The feed's zones and the household's.
 * @returns The key.
 */
function keyOf(
  time: ICAL.Time,
  tzid: string | null,
  allDay: boolean,
  context: Context,
): OriginalStart {
  if (allDay) return plainDateOf(time).toString();
  if (time.isDate) {
    // A DATE value against a timed series names the day; its start in the household's zone is the best match.
    return plainDateOf(time)
      .toZonedDateTime({ timeZone: context.householdZone })
      .toInstant()
      .toString();
  }
  return instantOf(time, tzid, context).instant.toString();
}
