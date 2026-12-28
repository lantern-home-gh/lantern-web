# Proton Calendar

Lantern subscribes to a Proton calendar through a share link (CAL-5): Proton serves an iCalendar feed to anyone holding the link. The link is the credential (for a full-view link it also unlocks the events, which are end-to-end encrypted otherwise), so Lantern stores it encrypted, like every subscription link. Lantern fetches it only after an admin subscribes (SPEC Section 9). The import engine is #102's (`docs/integrations/icloud.md`, "Implementation").

Verified on 2026-10-17 against Proton's support article "How to share a calendar with anyone via a link" (`proton.me/support/share-calendar-via-link`). Proton publishes no example of a link or of the feed it serves, so the feed's shape below is not verified; `packages/core/src/feeds/fixtures/proton-family.ics` is hand-made in the standard iCalendar shape and will be replaced by a real export (#159).

## The link (what the household does)

- Needs a paid Proton plan, and the Proton Calendar web app (links can't be made in the mobile apps).
- Settings, then All settings, then Calendars; select the calendar; under **Share with anyone**, **Create link**; choose **Full view** (titles, descriptions, participants, locations) or **Limited view** (busy times only); **Copy link**.
- Lantern needs **Full view**: a limited view has no titles, so every event would read "Untitled".
- Each calendar can have up to five links, each with its own label. **Actions → Delete link** stops one; deleting the calendar deletes its links. To replace a link, create a new one, paste it into Lantern, then delete the old one.
- Opening the link in a browser downloads an ICS file; that copy doesn't stay in sync.

`docs/guide/setup/proton.md` turns this into the household's guide; Lantern recognises Proton links by their host (any `proton.me` or `protonmail.com` host, since Proton doesn't document the link's form) and shows Proton's steps and fixes.

## Refresh

- Proton says changes can take up to eight hours to reach people with access through a link, so a change made in Proton Calendar may show in Lantern much later than one made in Google or iCloud. Lantern's own polling (every 15 minutes) doesn't shorten that.

## To verify with a real link (#159)

- The link's host and form, how a deleted link answers (Lantern's errors map 404 and 410 to `not_found`, 401 and 403 to `forbidden`), compression, and caching headers.
- The feed: `PRODID`, `VTIMEZONE`s, and how a cancelled occurrence appears (an `EXDATE`, or a `RECURRENCE-ID` override with `STATUS:CANCELLED`; Lantern handles both).
