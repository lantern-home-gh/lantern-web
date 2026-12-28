// overdue-day.test.ts: an overdue chore's day in words: the weekday alone within the last six days, and the month and
// day too further back, so two Thursdays a week apart no longer both read "Thu" (#1403).

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { overdueDay } from "./overdue-day";

// A Thursday.
const TODAY = Temporal.PlainDate.from("2031-03-13");

describe("overdueDay", () => {
  it("CHR-3: names a day up to six days back by its weekday", () => {
    expect(overdueDay(TODAY.subtract({ days: 1 }), TODAY, "en-US")).toBe("Wed");
    expect(overdueDay(TODAY.subtract({ days: 6 }), TODAY, "en-US")).toBe("Fri");
  });

  // Owed times reach back 14 days, so last Thursday and the one before must differ.
  it("CHR-3: adds the month and day a week back and further", () => {
    expect(overdueDay(TODAY.subtract({ days: 7 }), TODAY, "en-US")).toBe("Thu, Mar 6");
    expect(overdueDay(TODAY.subtract({ days: 14 }), TODAY, "en-US")).toBe("Thu, Feb 27");
  });

  it("words the day in the locale given", () => {
    expect(overdueDay(TODAY.subtract({ days: 7 }), TODAY, "en-GB")).toBe("Thu 6 Mar");
  });
});
