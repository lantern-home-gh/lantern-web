// countdowns.test.ts: the day arithmetic behind countdowns: the next birthday across a year end and for a Feb 29
// birthday, and whole days left across a clock change and a year end.

import { Temporal, daysUntil } from "@app/shared";
import { describe, expect, it } from "vitest";
import { nextBirthday } from "./countdowns";

const day = (text: string) => Temporal.PlainDate.from(text);

describe("nextBirthday", () => {
  it("is this year's until it has passed, then next year's, and today on the day", () => {
    expect(nextBirthday(day("2015-06-10"), day("2032-03-01")).toString()).toBe("2032-06-10");
    expect(nextBirthday(day("2015-06-10"), day("2032-06-10")).toString()).toBe("2032-06-10");
    expect(nextBirthday(day("2015-01-02"), day("2032-12-31")).toString()).toBe("2033-01-02");
  });

  it("puts a Feb 29 birthday on Feb 28 in years without one", () => {
    expect(nextBirthday(day("2016-02-29"), day("2033-01-10")).toString()).toBe("2033-02-28");
    expect(nextBirthday(day("2016-02-29"), day("2032-01-10")).toString()).toBe("2032-02-29");
  });
});

describe("daysUntil", () => {
  it("counts calendar days, so a clock change in between doesn't shift it", () => {
    // London's clocks go forward on 28 March 2032; the count is still whole days.
    expect(daysUntil(day("2032-03-27"), day("2032-03-29"))).toBe(2);
    expect(daysUntil(day("2032-12-30"), day("2033-01-02"))).toBe(3);
    expect(daysUntil(day("2032-05-01"), day("2032-05-01"))).toBe(0);
    expect(daysUntil(day("2032-05-02"), day("2032-05-01"))).toBe(0);
  });
});
