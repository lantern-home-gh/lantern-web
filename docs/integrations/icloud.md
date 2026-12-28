# Apple iCloud calendars

Lantern subscribes to an iCloud calendar through its public calendar link (CAL-5): a read-only iCalendar feed that Apple serves to anyone holding the link. There is no API key and no sign-in; the link is the credential, so Lantern stores it encrypted (`calendar_feed.url_encrypted`, `packages/core/src/crypto.ts`). Lantern fetches it only after an admin subscribes (SPEC Section 9).

Verified on 2026-10-16 against Apple's Calendar guide (`support.apple.com/guide/calendar/icl32362`, "Share calendars on Mac") and by fetching Apple's own public calendar at `https://calendars.icloud.com/holidays/us_en.ics`. Behaviour of personal published calendars marked "community" below comes from user reports, not Apple; it is to be confirmed against a real published link.

## Making a calendar public (what the household does)

- **Mac (Calendar):** View > Show Calendar List; hover over an iCloud calendar and click its Share Calendar button; select **Public Calendar**; click Done. The link is offered by the same Share Calendar panel.
- **iPhone or iPad:** Calendars, then the info button next to the iCloud calendar, then turn on **Public Calendar** and tap **Share Link**.
- Subscribers can view the calendar but not change it. Anyone with the link can read it.
- Turning Public Calendar off and on again makes a new link, and the old one stops working (community); Lantern then reports `not_found` and the admin pastes the new link.

`docs/guide/setup/apple.md` (#103) turns this into the household's guide.

## The link and the request

- The link looks like `webcal://p47-caldav.icloud.com/published/2/<long token>`. `webcal:` only tells a calendar app to subscribe; the feed is served over HTTPS.
- **Host (community, 2021):** fetching the link with only the scheme changed has been reported to answer 404, while the same path on `p47-calendars.icloud.com` answers with the calendar. Apple's own public calendars are on `calendars.icloud.com`. Lantern tries the `calendars` host first and the link as given second, and remembers whichever answered (`feedUrlCandidates` in `packages/core/src/feeds/fetch.ts`).
- **Response (observed on Apple's holiday feed):** `200` with `Content-Type: text/calendar; charset=UTF-8`, `Content-Encoding: gzip` (always, declared in the header, so a standard fetch decodes it), and an `ETag`. A conditional request with `If-None-Match` still answers `200` with the whole body, so Lantern also keeps a SHA-256 of the last body and skips an import when it hasn't changed. Lantern sends the ETag anyway; a server that honours it saves the transfer.
- **The calendar (observed):** `X-WR-CALNAME` names it; events carry `UID`, `DTSTAMP`, `X-APPLE-*` properties, and yearly rules with `COUNT`, `BYDAY`, and `BYMONTH`. Personal calendars add `VTIMEZONE` blocks with IANA TZIDs such as `America/New_York`, `RECURRENCE-ID` overrides, `EXDATE`s, alarms, and structured locations.

## Limits and fair use

- Apple publishes no rate limit for public calendars. Lantern fetches each feed every 15 minutes (CAL-6), which is in line with what Apple's own Calendar app offers ("Auto-refresh" every 5 or 15 minutes, hourly, daily, or weekly). A failing feed backs off from 15 minutes, doubling, to once a day.
- Each request has a 20-second timeout and a 10 MB limit.

## Implementation

- `packages/core/src/feeds/fetch.ts`: the link's candidate addresses, conditional headers, limits, and the plain-language error codes (`FEED_ERROR_CODES` in `@app/shared`).
- `packages/core/src/feeds/parse.ts`: iCalendar to Lantern's events with ical.js.
- `packages/core/src/feeds/sync.ts`: subscribing, syncing, and the backoff; the worker's `sync-feeds` job runs it every minute for the feeds that are due.
- Tests use `packages/core/src/feeds/fixtures/` and a local HTTP server, never Apple's servers.
