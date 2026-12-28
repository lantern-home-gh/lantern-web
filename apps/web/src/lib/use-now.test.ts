// use-now.test.ts: the clock's ticks land as the wall clock's minute turns, in zones off UTC by part of an hour, across
// a DST change, and before 1970.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { msToNextMinute, sameMinute } from "./use-now";

const at = (text: string) => Temporal.Instant.from(text);

describe("msToNextMinute", () => {
  // The bug: an interval from mount left a screen mounted at :41 seconds turning its clock 41 seconds late.
  it("waits until the next whole minute, not a minute from now", () => {
    expect(msToNextMinute(at("2031-03-12T07:29:41.250Z"))).toBe(18_750);
    expect(msToNextMinute(at("2031-03-12T07:29:59.999Z"))).toBe(1);
  });

  it("waits the whole next minute when exactly on one", () => {
    expect(msToNextMinute(at("2031-03-12T07:30:00Z"))).toBe(60_000);
  });

  it("lands on the wall clock's minute in a zone a part of an hour off UTC", () => {
    const now = at("2031-03-12T07:29:41.250Z");
    for (const zone of ["Asia/Kathmandu", "Australia/Eucla", "America/St_Johns"]) {
      const next = now.add({ milliseconds: msToNextMinute(now) }).toZonedDateTimeISO(zone);
      expect([next.second, next.millisecond]).toEqual([0, 0]);
    }
  });

  // London's clocks go forward from 01:00 to 02:00 on 30 March 2031: the tick before it lands on the new hour's start.
  it("lands on the minute across a DST change", () => {
    const now = at("2031-03-30T00:59:30Z");
    const next = now.add({ milliseconds: msToNextMinute(now) }).toZonedDateTimeISO("Europe/London");
    expect(next.toPlainTime().toString()).toBe("02:00:00");
  });

  it("counts minutes before 1970 the same way", () => {
    expect(msToNextMinute(at("1969-12-31T23:59:30Z"))).toBe(30_000);
  });
});

describe("sameMinute", () => {
  it("is true within a minute and false across its turn", () => {
    expect(sameMinute(at("2031-03-12T07:29:00Z"), at("2031-03-12T07:29:59.999Z"))).toBe(true);
    expect(sameMinute(at("2031-03-12T07:29:59.999Z"), at("2031-03-12T07:30:00Z"))).toBe(false);
    expect(sameMinute(at("1969-12-31T23:59:59Z"), at("1970-01-01T00:00:00Z"))).toBe(false);
  });
});
