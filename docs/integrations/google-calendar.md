# Google Calendar

Lantern subscribes to a Google calendar through its secret iCal address (CAL-5): a read-only iCalendar feed Google serves to anyone holding the link. There is no API key and no sign-in; the link is the credential, so Lantern stores it encrypted, like every subscription link. Lantern fetches it only after an admin subscribes (SPEC Section 9). The import engine is the one #102 built (`docs/integrations/icloud.md`, "Implementation"); this page records what is different about Google.

Verified on 2026-10-17 against Google Calendar Help ("Sync your calendar with computer programs", `support.google.com/calendar/answer/37648`) and by fetching Google's public "Holidays in United States" calendar (`https://calendar.google.com/calendar/ical/en.usa%23holiday%40group.v.calendar.google.com/public/basic.ics`). The shape of personal calendars below comes from Google's exports as widely documented, and is to be confirmed against a real secret address (#159).

## The link (what the household does)

- Google Calendar on the web: Settings, then the calendar under "Settings for my calendars", then **Integrate calendar**, then **Secret address in iCal format**. It is not available in the phone apps.
- It looks like `https://calendar.google.com/calendar/ical/<calendar id>/private-<32 hex digits>/basic.ics`.
- **Reset** makes a new secret address, and the old one stops working; Lantern then reports `not_found` and the admin pastes the new one.
- If the section is missing, the account belongs to an organisation whose admin has turned off sharing calendars outside it (Google Workspace); the household asks the admin or uses another calendar.

`docs/guide/setup/google.md` turns this into the household's guide; Lantern recognises Google links by their host (`feedProviderOf` in `@app/shared`) and shows Google's steps and fixes.

## The response (observed on the public holidays calendar)

- `200` with `Content-Type: text/calendar; charset=utf-8` and `Content-Encoding: gzip`.
- **No `ETag` and no `Last-Modified`**, and `Cache-Control: no-cache, no-store, max-age=0, must-revalidate`: there is nothing to make a conditional request with.
- **`DTSTAMP` on every event is the time of the request**, so the body differs on every fetch and the body hash never matches. Lantern still writes and announces only the events whose own fields changed (`sameEventColumns`), so an unchanged Google calendar costs a parse every 15 minutes and nothing else (`packages/core/src/feeds/providers.int.test.ts`).
- A `Set-Cookie` for google.com, which Lantern ignores.
- A secret address that doesn't exist answers `404`.

## The calendar

- `PRODID:-//Google Inc//Google Calendar 70.9054//EN`, `X-WR-CALNAME`, `X-WR-TIMEZONE`, and `X-WR-CALDESC`.
- The holidays calendar has one all-day event per holiday per year, with no rules, from five years back to five years ahead (2021 to 2031 in October 2026), and UIDs like `20311127_<id>@google.com`.
- Personal calendars: a `VTIMEZONE` with `X-LIC-LOCATION` for each IANA zone used; series with `RRULE` (`UNTIL` in UTC, `WKST`) and `EXDATE;TZID=` for deleted occurrences; a moved occurrence as its own `VEVENT` with the same `UID` and a `RECURRENCE-ID`; `ORGANIZER`, `ATTENDEE`, and `X-GOOGLE-CONFERENCE`; and `DESCRIPTION` in HTML when it was written in Google's rich-text editor (`<br>`, `<b>`, `<a href>`), which Lantern turns into plain text (`packages/core/src/feeds/html-text.ts`).

## Limits and refresh

- Google publishes no rate limit for secret addresses. Lantern fetches every 15 minutes (CAL-6), with the same 20-second timeout and 10 MB limit as every feed.
- A change in Google Calendar shows up in the feed within minutes.
