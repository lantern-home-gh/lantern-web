// vtimezone.test.ts: the VTIMEZONE blocks outbound feeds carry.

// ical.js, which knows no IANA zones by itself, reads them back and converts wall-clock times to the same instants
// Temporal does, either side of each clock change, in both hemispheres, and for a zone without changes.

import { Temporal } from "@app/shared";
import ICAL from "ical.js";
import { describe, expect, it } from "vitest";
import { vtimezone } from "./vtimezone";

const WINDOW = {
  start: Temporal.Instant.from("2031-06-01T00:00:00Z"),
  end: Temporal.Instant.from("2033-06-01T00:00:00Z"),
};

// The instant ical.js gives a wall-clock time in the generated zone.
function viaIcal(zone: ICAL.Timezone, local: string): string {
  const time = Temporal.PlainDateTime.from(local);
  const ical = ICAL.Time.fromData(
    {
      year: time.year,
      month: time.month,
      day: time.day,
      hour: time.hour,
      minute: time.minute,
      second: 0,
      isDate: false,
    },
    zone,
  );
  return Temporal.Instant.fromEpochMilliseconds(ical.toUnixTime() * 1000).toString();
}

describe("vtimezone", () => {
  for (const [tzid, times] of [
    [
      "Europe/London",
      ["2032-03-27T12:00", "2032-03-29T12:00", "2032-10-30T12:00", "2032-11-01T12:00"],
    ],
    [
      "America/New_York",
      ["2032-03-13T09:00", "2032-03-15T09:00", "2032-11-06T09:00", "2032-11-08T09:00"],
    ],
    [
      "Australia/Sydney",
      ["2032-04-03T16:00", "2032-04-05T16:00", "2032-10-02T16:00", "2032-10-04T16:00"],
    ],
    ["Asia/Tokyo", ["2032-01-15T09:00", "2032-07-15T09:00"]],
  ] as const) {
    it(`places wall-clock times in ${tzid} where Temporal does`, () => {
      const zone = new ICAL.Timezone(vtimezone(tzid, WINDOW));
      for (const local of times) {
        expect(viaIcal(zone, local), local).toBe(
          Temporal.PlainDateTime.from(local).toZonedDateTime(tzid).toInstant().toString(),
        );
      }
    });
  }

  it("lists each change in the window, and a zone without changes as one block", () => {
    const london = vtimezone("Europe/London", WINDOW);
    // Oct 2031, Mar and Oct 2032, Mar 2033, after the opening block.
    expect(london.getAllSubcomponents().map((block) => block.name)).toEqual([
      "standard",
      "standard",
      "daylight",
      "standard",
      "daylight",
    ]);
    expect(vtimezone("Asia/Tokyo", WINDOW).getAllSubcomponents()).toHaveLength(1);
  });
});
