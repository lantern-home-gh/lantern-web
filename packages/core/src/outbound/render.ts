// render.ts: the ICS behind an outbound feed: the household's events as an iCalendar file that Google Calendar, Apple
// Calendar, Proton, or any calendar app can subscribe to.

// Series go out as they are stored (a master with its RRULE and EXDATEs, and its overrides with RECURRENCE-ID), so apps
// expand them themselves; birthdays become yearly all-day events and holidays dated ones; every zone used gets a
// VTIMEZONE. Written with ical.js.

import { Temporal, nowInstant } from "@app/shared";
import ICAL from "ical.js";
import type { Db } from "../db";
import { calendarInclude, eventInclude, toCalendarRecord, toEventRecord } from "../db/calendar";
import { fromInstant, toPlainDate } from "../db/dates";
import { getHouseholdIntl } from "../household/household";
import { holidayOccurrences } from "../calendar/holidays";
import { loadRules, ruleAssigner } from "../calendar/rules";
import type { CalendarRecord, EventRecord, OriginalStart } from "../calendar/types";
import { vtimezone } from "./vtimezone";

/** What a feed is, as rendering needs it (#170 stores these). */
export interface OutboundFeedConfig {
  /** The calendar's name in subscribers' apps. */
  readonly name: string;
  /** `members`: only events for these members (after rules), and holidays that belong to everyone. */
  readonly memberIds: readonly string[] | null;
  /** Subscribed calendars too; off by default, since a Google calendar fed back into Google doubles every event. */
  readonly includeImported: boolean;
  /** Event notes (DESCRIPTION); off by default, since a feed's link can travel further than the household. */
  readonly includeNotes: boolean;
  /**
   * Only these local calendars, and no holidays or birthdays: a calendar shared with a linked household (LNK-2), its
   * events whole, series and overrides as stored. Every calendar of the kinds above by default.
   */
  readonly calendarIds?: readonly string[];
}

/** How far back a feed reaches: series and events that ended before this are left out, so feeds stay small. */
const HISTORY_DAYS = 365;
/** How far ahead holidays are listed, and VTIMEZONEs place an endless series. */
const AHEAD_YEARS = 10;
const HOLIDAY_AHEAD_DAYS = 730;
/** Subscribers are asked to come back hourly; Google keeps its own, slower schedule whatever the feed says. */
const REFRESH = "PT1H";

/**
 * Renders a feed.
 *
 * @param db - The database client.
 * @param feed - Which events, and with what.
 * @param options - For tests: the moment of rendering (now by default).
 * @param options.now - The moment, which also stamps DTSTAMP.
 * @returns The iCalendar text, CRLF line endings, lines folded at 75 octets.
 */
export async function renderFeed(
  db: Db,
  feed: OutboundFeedConfig,
  options: { now?: Temporal.Instant } = {},
): Promise<string> {
  const now = options.now ?? nowInstant();
  const intl = await getHouseholdIntl(db);
  const since = now.subtract({ hours: 24 * HISTORY_DAYS });
  // Invites are imported too: the organizer's events, with the organizer's details.
  const kinds = feed.includeImported
    ? (["local", "feed", "holiday", "invited", "birthdays"] as const)
    : (["local", "holiday", "birthdays"] as const);
  const [calendarRows, memberRows, rules, eventRows] = await Promise.all([
    db.calendar.findMany({
      where:
        feed.calendarIds === undefined
          ? { deletedAt: null, visible: true, kind: { in: [...kinds] } }
          : { deletedAt: null, kind: "local", id: { in: [...feed.calendarIds] } },
      include: calendarInclude,
    }),
    db.member.findMany({
      where: { active: true },
      select: { id: true, name: true, birthday: true, color: true },
    }),
    loadRules(db),
    db.event.findMany({
      where: {
        deletedAt: null,
        hidden: false,
        OR: [{ spanEnd: null }, { spanEnd: { gt: fromInstant(since) } }],
      },
      include: eventInclude,
    }),
  ]);
  const calendars = new Map<string, CalendarRecord>(
    calendarRows.map((row) => [row.id, toCalendarRecord(row)]),
  );
  const ruleMembers = ruleAssigner(rules);
  const wanted = feed.memberIds === null ? null : new Set(feed.memberIds);
  const forFeed = (memberIds: readonly string[]) =>
    wanted === null || memberIds.some((id) => wanted.has(id));

  const root = new ICAL.Component(["vcalendar", [], []]);
  root.addPropertyWithValue("version", "2.0");
  root.addPropertyWithValue("prodid", "-//Lantern//Lantern family calendar//EN");
  root.addPropertyWithValue("calscale", "GREGORIAN");
  root.addPropertyWithValue("method", "PUBLISH");
  root.addPropertyWithValue("x-wr-calname", feed.name);
  root.addPropertyWithValue("x-wr-timezone", intl.timeZone);
  root.addPropertyWithValue("x-published-ttl", REFRESH);
  root
    .addPropertyWithValue("refresh-interval", ICAL.Duration.fromString(REFRESH))
    .setParameter("value", "DURATION");

  const stamp = utcTime(now);
  const zones = new Map<string, Temporal.Instant>();
  const events: ICAL.Component[] = [];

  // Stored events, a series at a time: the master decides who the series is for, so its overrides go with it.
  const records = eventRows.map(toEventRecord).filter((event) => calendars.has(event.calendarId));
  const series = new Map<string, EventRecord[]>();
  for (const event of records) {
    const key = `${event.calendarId}\u0000${event.uid}`;
    series.set(key, [...(series.get(key) ?? []), event]);
  }
  for (const rows of series.values()) {
    const master = rows.find((row) => row.recurrenceId === null) ?? rows[0];
    if (master === undefined) continue;
    const calendar = calendars.get(master.calendarId);
    if (calendar === undefined) continue;
    const memberIds = master.membersManual
      ? master.memberIds
      : (ruleMembers(master.title) ?? calendar.defaultMemberIds);
    if (!forFeed(memberIds)) continue;
    for (const row of rows) {
      events.push(storedEvent(row, master, stamp, feed.includeNotes));
      if (!row.when.allDay) {
        const earliest = zones.get(row.when.tzid);
        if (earliest === undefined || Temporal.Instant.compare(row.when.start, earliest) < 0) {
          zones.set(row.when.tzid, row.when.start);
        }
      }
    }
  }

  // Birthdays (MEM-3): yearly all-day events, each the member's own.
  if (calendarRows.some((row) => row.kind === "birthdays")) {
    for (const member of memberRows) {
      if (member.birthday === null || !forFeed([member.id])) continue;
      events.push(birthdayEvent(member.id, member.name, toPlainDate(member.birthday), stamp));
    }
  }

  // Holidays (CAL-9): dated events for the next two years, everyone's unless their calendar names members.
  const holidays = await holidayOccurrences(
    calendarRows.flatMap((row) =>
      row.kind === "holiday" && row.holidayCountry !== null
        ? [
            {
              id: row.id,
              country: row.holidayCountry,
              region: row.holidayRegion,
              types: row.holidayTypes,
              color: row.color,
              defaultMemberIds: row.defaultMembers.map((member) => member.memberId),
            },
          ]
        : [],
    ),
    { start: since, end: now.add({ hours: 24 * HOLIDAY_AHEAD_DAYS }) },
    intl,
    new Map(memberRows.map((member) => [member.id, member.color])),
  );
  for (const holiday of holidays) {
    if (holiday.memberIds.length > 0 && !forFeed(holiday.memberIds)) continue;
    if (!holiday.when.allDay) continue;
    const vevent = new ICAL.Component("vevent");
    vevent.addPropertyWithValue("uid", `${holiday.eventId}@lantern`);
    vevent.addPropertyWithValue("dtstamp", stamp);
    vevent.addPropertyWithValue("dtstart", dateTime(holiday.when.startDate));
    vevent.addPropertyWithValue("dtend", dateTime(holiday.when.endDate));
    vevent.addPropertyWithValue("summary", holiday.title);
    vevent.addPropertyWithValue("transp", "TRANSPARENT");
    events.push(vevent);
  }

  const until = now.add({ hours: 24 * 365 * AHEAD_YEARS });
  for (const [tzid, earliest] of [...zones].sort(([a], [b]) => a.localeCompare(b))) {
    if (tzid === "UTC") continue;
    root.addSubcomponent(vtimezone(tzid, { start: earliest.subtract({ hours: 24 }), end: until }));
  }
  for (const vevent of events) root.addSubcomponent(vevent);
  return `${root.toString()}\r\n`;
}

/**
 * One stored event as a VEVENT: a single event, a series master with its rule and EXDATEs, or an override keyed by
 * the occurrence it replaces. Overrides take their master's zone for RECURRENCE-ID, which names the original start.
 *
 * @param row - The row.
 * @param master - Its series' master (the row itself for a master or a single event).
 * @param stamp - DTSTAMP.
 * @param withNotes - Whether DESCRIPTION goes in.
 * @returns The VEVENT.
 */
function storedEvent(
  row: EventRecord,
  master: EventRecord,
  stamp: ICAL.Time,
  withNotes: boolean,
): ICAL.Component {
  const vevent = new ICAL.Component("vevent");
  vevent.addPropertyWithValue("uid", row.uid);
  vevent.addPropertyWithValue("dtstamp", stamp);
  vevent.addPropertyWithValue("sequence", row.sequence);
  if (row.when.allDay) {
    vevent.addPropertyWithValue("dtstart", dateTime(row.when.startDate));
    vevent.addPropertyWithValue("dtend", dateTime(row.when.endDate));
  } else {
    // A series keeps its zone whatever, since its rule repeats on the zone's wall clock.
    const single = row.rrule === null;
    addZoned(vevent, "dtstart", row.when.start, row.when.tzid, single);
    addZoned(vevent, "dtend", row.when.end, row.when.tzid, single);
  }
  if (row.recurrenceId !== null) addKey(vevent, "recurrence-id", row.recurrenceId, master);
  if (row.rrule !== null) vevent.addPropertyWithValue("rrule", ICAL.Recur.fromString(row.rrule));
  for (const key of row.exdates) addKey(vevent, "exdate", key, row);
  vevent.addPropertyWithValue("summary", row.title);
  if (row.location !== null) vevent.addPropertyWithValue("location", row.location);
  if (withNotes && row.description !== null) {
    vevent.addPropertyWithValue("description", row.description);
  }
  return vevent;
}

/**
 * A member's birthday as a yearly all-day event from their date of birth. A Feb 29 birthday recurs on the last day of
 * February, as the calendar shows it (Feb 28 in other years, decision record 59).
 *
 * @param memberId - The member, for a stable UID.
 * @param name - Their name, the title after a cake.
 * @param birthday - Their date of birth.
 * @param stamp - DTSTAMP.
 * @returns The VEVENT.
 */
function birthdayEvent(
  memberId: string,
  name: string,
  birthday: Temporal.PlainDate,
  stamp: ICAL.Time,
): ICAL.Component {
  const vevent = new ICAL.Component("vevent");
  vevent.addPropertyWithValue("uid", `birthday-${memberId}@lantern`);
  vevent.addPropertyWithValue("dtstamp", stamp);
  vevent.addPropertyWithValue("dtstart", dateTime(birthday));
  vevent.addPropertyWithValue("dtend", dateTime(birthday.add({ days: 1 })));
  const leapDay = birthday.month === 2 && birthday.day === 29;
  vevent.addPropertyWithValue(
    "rrule",
    ICAL.Recur.fromString(leapDay ? "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1" : "FREQ=YEARLY"),
  );
  vevent.addPropertyWithValue("summary", `🎂 ${name}`);
  vevent.addPropertyWithValue("transp", "TRANSPARENT");
  return vevent;
}

/**
 * Adds an instant as a local date-time in its zone, with TZID (or as UTC for UTC).
 *
 * A local time the autumn change repeats (01:30 on the night London's clocks go back) names two instants. RFC 5545
 * says the first, but calendar apps differ (ical.js takes the second), so an occurrence that isn't part of a rule goes
 * out in UTC when its local time is ambiguous; a series can't, since its rule repeats on the zone's wall clock.
 *
 * @param vevent - The event.
 * @param name - The property.
 * @param instant - The instant.
 * @param tzid - The zone it was authored in.
 * @param utcIfAmbiguous - Whether an ambiguous local time may go out in UTC instead.
 */
function addZoned(
  vevent: ICAL.Component,
  name: string,
  instant: Temporal.Instant,
  tzid: string,
  utcIfAmbiguous = false,
): void {
  if (tzid === "UTC" || (utcIfAmbiguous && isAmbiguous(instant, tzid))) {
    vevent.addPropertyWithValue(name, utcTime(instant));
    return;
  }
  const local = instant.toZonedDateTimeISO(tzid);
  const property = vevent.addPropertyWithValue(
    name,
    ICAL.Time.fromData({
      year: local.year,
      month: local.month,
      day: local.day,
      hour: local.hour,
      minute: local.minute,
      second: local.second,
      isDate: false,
    }),
  );
  property.setParameter("tzid", tzid);
}

/**
 * Adds an occurrence key (an EXDATE or a RECURRENCE-ID): a date for an all-day series, else the instant in the
 * series' zone.
 *
 * @param vevent - The event.
 * @param name - The property.
 * @param key - The key, as Lantern stores it.
 * @param series - The row whose zone applies.
 */
function addKey(
  vevent: ICAL.Component,
  name: string,
  key: OriginalStart,
  series: EventRecord,
): void {
  if (series.when.allDay) {
    vevent.addPropertyWithValue(name, dateTime(Temporal.PlainDate.from(key)));
    return;
  }
  addZoned(vevent, name, Temporal.Instant.from(key), series.when.tzid);
}

/**
 * Whether an instant's local time in a zone happens twice (the hour the clocks go back).
 *
 * @param instant - The instant.
 * @param tzid - The zone.
 * @returns True when the local time names two instants.
 */
function isAmbiguous(instant: Temporal.Instant, tzid: string): boolean {
  const local = instant.toZonedDateTimeISO(tzid).toPlainDateTime();
  const earlier = local.toZonedDateTime(tzid, { disambiguation: "earlier" });
  const later = local.toZonedDateTime(tzid, { disambiguation: "later" });
  return !earlier.equals(later);
}

function dateTime(date: Temporal.PlainDate): ICAL.Time {
  return ICAL.Time.fromData({ year: date.year, month: date.month, day: date.day, isDate: true });
}

function utcTime(instant: Temporal.Instant): ICAL.Time {
  const utc = instant.toZonedDateTimeISO("UTC");
  return ICAL.Time.fromData(
    {
      year: utc.year,
      month: utc.month,
      day: utc.day,
      hour: utc.hour,
      minute: utc.minute,
      second: utc.second,
      isDate: false,
    },
    ICAL.Timezone.utcTimezone,
  );
}
