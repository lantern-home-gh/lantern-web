// meal-week.test.ts: "this week" for meals is the household's: today in its zone, cut by its week start, whatever the
// device's zone, on either side of a DST change.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { mealWeekStartFor } from "./meal-week";

const at = (instant: string) => Temporal.Instant.from(instant);

describe("mealWeekStartFor", () => {
  it("MEAL-2: cuts Sunday weeks and Monday weeks across London's spring DST change", () => {
    // London: Sunday 30 March 2031, clocks go forward at 01:00 GMT.
    expect(mealWeekStartFor(at("2031-03-29T23:30:00Z"), "Europe/London", 0).toString()).toBe(
      "2031-03-23",
    );
    expect(mealWeekStartFor(at("2031-03-30T00:30:00Z"), "Europe/London", 0).toString()).toBe(
      "2031-03-30",
    );
    expect(mealWeekStartFor(at("2031-03-30T23:30:00Z"), "Europe/London", 0).toString()).toBe(
      "2031-03-30",
    );
    expect(mealWeekStartFor(at("2031-03-30T22:30:00Z"), "Europe/London", 1).toString()).toBe(
      "2031-03-24",
    );
    // 23:30 UTC on Sunday is 00:30 BST on Monday: a new Monday week.
    expect(mealWeekStartFor(at("2031-03-30T23:30:00Z"), "Europe/London", 1).toString()).toBe(
      "2031-03-31",
    );
  });

  it("uses the household's zone, not the device's", () => {
    const instant = at("2031-03-29T23:30:00Z");
    expect(mealWeekStartFor(instant, "Europe/London", 0).toString()).toBe("2031-03-23");
    expect(mealWeekStartFor(instant, "Europe/Berlin", 0).toString()).toBe("2031-03-30");
    expect(mealWeekStartFor(instant, "America/New_York", 1).toString()).toBe("2031-03-24");
  });
});
