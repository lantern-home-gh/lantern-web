# Calendar feed fixtures

iCalendar files for the feed parser and sync tests (`../parse.test.ts`, `../sync.int.test.ts`). ICS files can't hold comments, so they are described here.

- `apple-us-holidays.ics`: real. The first twelve events of Apple's public US holidays calendar, fetched from `https://calendars.icloud.com/holidays/us_en.ics` on 2026-10-16, otherwise unchanged (CRLF line endings, Apple's properties). It is what an iCloud-served feed looks like: all-day events, yearly rules with `COUNT` and `BYDAY`/`BYMONTH`, and `X-APPLE-*` properties.
- `google-us-holidays.ics`: real. The 2031 events (the last year it lists) of Google's public "Holidays in United States" calendar, fetched from `https://calendar.google.com/calendar/ical/en.usa%23holiday%40group.v.calendar.google.com/public/basic.ics` on 2026-10-17, otherwise unchanged. One all-day event per holiday, no rules, and a `DTSTAMP` that is the time of the fetch (`docs/integrations/google-calendar.md`).
- `google-family.ics`: synthetic, in the shape Google exports a personal calendar (`X-LIC-LOCATION` time zones, `UNTIL` in UTC, `EXDATE;TZID=`, an override `VEVENT` with `RECURRENCE-ID`, attendees, a Meet link, HTML notes). Dates are in 2032, around London's and New York's clock changes:
  - a Tuesday series in London across 28 March, with a deleted week and a week moved to Wednesday;
  - a Monday series on New York time across 14 March, before London changes;
  - 01:30 on 28 March (skipped in London) and on 31 October (repeated);
  - a five-day all-day event, and an event from 21:00 to 01:00.
- `proton-family.ics`: synthetic, in standard iCalendar shape with Proton's `PRODID`, since Proton publishes no sample (`docs/integrations/proton-calendar.md`). Dates are in 2032, around Sydney's clock changes: a Thursday series across 4 April with a week moved and a week cancelled by a `STATUS:CANCELLED` override; an overnight event across 3 October; a three-day all-day event; a UTC time.
- `icloud-family.ics`: synthetic, written in the shape iCloud publishes a family calendar (`X-WR-CALNAME`, `X-APPLE-CALENDAR-COLOR`, a `VTIMEZONE` for `America/New_York`, alarms, structured locations). It covers what the parser must handle:
  - a weekly series (Tuesdays and Thursdays) with an `EXDATE`, an override that moves one occurrence, and a cancelled occurrence (`STATUS:CANCELLED` with a `RECURRENCE-ID`);
  - a three-day all-day event, and a timed event that crosses midnight;
  - a UTC time, a floating time, and an Outlook-style `TZID` ("Eastern Standard Time") resolved through its own `VTIMEZONE`;
  - an event without a `UID`, one without an end, and one with an hourly rule Lantern doesn't expand.

Real exports of personal iCloud, Google, and Proton calendars (SPEC Section 13, asked for in #159) replace or join the synthetic files as they become available; a personal calendar's events must be scrubbed of names and places first. `../providers.int.test.ts` imports every file here and states the expected times, worked out by hand from each zone's rules.
