// bounded-iterator.test.ts: a repeat rule whose day never comes ends instead of searching for ever, and ordinary rules
// yield what ical.js alone yields.

// Guards #2112: one stored rule such as "every day that is 30 February" held the server's thread for good. If the bound
// stops working (an ical.js upgrade that searches another way, say), these tests hang rather than fail.

import ICAL from "ical.js";
import { describe, expect, it } from "vitest";
import { iteratorOf, nextTime } from "./bounded-iterator";

/**
 * A rule's first occurrences through the bounded iterator.
 *
 * @param rule - The RRULE.
 * @param start - DTSTART, a date.
 * @param limit - The most to read.
 * @returns The occurrences as text.
 */
function walked(rule: string, start: string, limit: number): string[] {
  const iterator = iteratorOf(ICAL.Recur.fromString(rule), ICAL.Time.fromDateString(start));
  const found: string[] = [];
  while (iterator !== null && found.length < limit) {
    const next = nextTime(iterator);
    if (next === null) break;
    found.push(next.toString());
  }
  return found;
}

describe("iteratorOf", () => {
  it.each([
    // ical.js gives the first day before it searches, so it alone shows.
    ["FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30", "2026-12-01", ["2026-12-01"]],
    ["FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30;COUNT=5", "2026-12-01", ["2026-12-01"]],
    // The search is in the constructor: every fourth year's February has 28 or 29 days, and none a fifth Monday.
    ["FREQ=MONTHLY;INTERVAL=48;BYDAY=5MO", "2023-02-06", []],
  ])("ends %s, whose day never comes", (rule, start, expected) => {
    expect(walked(rule, start, 10)).toEqual(expected);
  });

  it("ends a rule that goes round the same year for ever, and one with a huge interval", () => {
    expect(walked("FREQ=WEEKLY;BYWEEKNO=-53;BYDAY=MO", "2026-12-07", 10)).toEqual(["2026-12-07"]);
    expect(walked("FREQ=DAILY;INTERVAL=999999999999", "2026-12-01", 10)).toEqual(["2026-12-01"]);
  });

  // Each year of this one takes milliseconds to work out, so counting years alone let it run for 12 seconds.
  it("ends a yearly rule with many weekdays and no matching position within a few seconds", () => {
    const weekdays = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
    const days = [1, 2, 3, 4, 5].flatMap((nth) => weekdays.map((day) => `${String(nth)}${day}`));
    const months = "1,2,3,4,5,6,7,8,9,10,11,12";
    const rule = `FREQ=YEARLY;BYMONTH=${months};BYDAY=${days.join(",")};BYSETPOS=300`;

    const before = performance.now();
    expect(walked(rule, "2026-05-11", 10)).toEqual([]);
    // Loose on purpose: about a second here, and a busy CI runner is slower.
    expect(performance.now() - before).toBeLessThan(5000);
  });

  it.each([
    ["FREQ=DAILY;BYMONTH=6,7,8", "1980-06-01"],
    ["FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR", "1990-01-01"],
    ["FREQ=MONTHLY;BYDAY=-1FR", "1970-01-30"],
    ["FREQ=MONTHLY;BYMONTHDAY=31", "1970-01-31"],
    ["FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1", "1970-01-30"],
    ["FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29", "1904-02-29"],
    ["FREQ=YEARLY;BYDAY=4TH;BYMONTH=11", "1950-11-23"],
    // Apple's birthday without a year.
    ["FREQ=YEARLY", "1604-05-04"],
  ])("yields every occurrence of %s that ical.js does", (rule, start) => {
    const plain = ICAL.Recur.fromString(rule).iterator(ICAL.Time.fromDateString(start));
    const expected = Array.from({ length: 1000 }, () => plain.next().toString());

    expect(walked(rule, start, 1000)).toEqual(expected);
  });
});
