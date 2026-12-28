// vtimezone.ts: VTIMEZONE components for outbound feeds, built from Temporal's own time zone data, so a calendar app
// that doesn't know an IANA name (or knows an older version of its rules) still places every event right.

// No library: each transition in the window becomes one STANDARD or DAYLIGHT block with its exact date.

import { Temporal } from "@app/shared";
import ICAL from "ical.js";

/**
 * A VTIMEZONE for a zone over a window: a STANDARD block for the offset at the start, then one block per transition
 * up to the end. RFC 5545 lets a component list its onsets one by one (each block's DTSTART) instead of with a rule;
 * that is exact for the past and for announced changes, where a rule would be a guess. A transition to a larger
 * offset is DAYLIGHT, any other STANDARD. A zone with no transitions gets the one STANDARD block.
 *
 * @param tzid - The IANA name.
 * @param window - The instants the feed's events cover.
 * @param window.start - The earliest start.
 * @param window.end - The latest instant the feed needs placed (a series without end is cut off here).
 * @returns The component.
 */
export function vtimezone(
  tzid: string,
  window: { start: Temporal.Instant; end: Temporal.Instant },
): ICAL.Component {
  const zone = new ICAL.Component("vtimezone");
  zone.addPropertyWithValue("tzid", tzid);
  let at = window.start.toZonedDateTimeISO(tzid);
  zone.addSubcomponent(onset("standard", at, at.offset, at.offset));
  for (;;) {
    const next = at.getTimeZoneTransition("next");
    if (next === null || Temporal.Instant.compare(next.toInstant(), window.end) > 0) break;
    const kind = next.offsetNanoseconds > at.offsetNanoseconds ? "daylight" : "standard";
    // The onset's DTSTART is the local time just before the change, in the offset being left (RFC 5545 3.6.5).
    const before = next.toInstant().toZonedDateTimeISO(at.offset);
    zone.addSubcomponent(onset(kind, before, at.offset, next.offset));
    at = next;
  }
  return zone;
}

/**
 * One STANDARD or DAYLIGHT block.
 *
 * @param kind - Which.
 * @param local - The onset's local date and time.
 * @param from - The offset before it, as `+01:00`.
 * @param to - The offset from it on.
 * @returns The block.
 */
function onset(
  kind: "standard" | "daylight",
  local: Temporal.ZonedDateTime,
  from: string,
  to: string,
): ICAL.Component {
  const block = new ICAL.Component(kind);
  block.addPropertyWithValue(
    "dtstart",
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
  block.addPropertyWithValue("tzoffsetfrom", ICAL.UtcOffset.fromString(from));
  block.addPropertyWithValue("tzoffsetto", ICAL.UtcOffset.fromString(to));
  return block;
}
