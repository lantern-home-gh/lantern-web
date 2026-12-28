// week-to-plan.test.ts: the next week still to plan: the first empty week after this one, all planned, and an unknown
// week offline.

import { describe, expect, it } from "vitest";
import { Temporal } from "./temporal";
import { startOfWeek } from "./week";
import { weekToPlan } from "./week-to-plan";

const day = (text: string) => Temporal.PlainDate.from(text);

/**
 * A lookup of planned weeks, by first day; any other week is unplanned, or unknown where `known` doesn't hold it.
 *
 * @param planned - The weeks with a meal.
 * @param known - The weeks known at all; every week when left out.
 * @returns The lookup.
 */
const lookup =
  (planned: readonly string[], known?: readonly string[]) => (week: Temporal.PlainDate) => {
    const key = week.toString();
    if (known !== undefined && !known.includes(key)) return undefined;
    return planned.includes(key);
  };

describe("weekToPlan", () => {
  const thisWeek = day("2031-11-17");

  it("MEAL-9: is the first week after this one with nothing planned", () => {
    expect(weekToPlan(thisWeek, lookup([]))?.toString()).toBe("2031-11-24");
    expect(weekToPlan(thisWeek, lookup(["2031-11-24", "2031-12-01"]))?.toString()).toBe(
      "2031-12-08",
    );
  });

  it("MEAL-9: skips this week, planned or not", () => {
    expect(weekToPlan(thisWeek, lookup(["2031-11-24"]))?.toString()).toBe("2031-12-01");
  });

  it("MEAL-9: is the week after the last one looked at when every one is planned", () => {
    const all = Array.from({ length: 8 }, (_, index) =>
      thisWeek.add({ days: 7 * (index + 1) }).toString(),
    );
    expect(weekToPlan(thisWeek, lookup(all))?.toString()).toBe("2032-01-19");
  });

  it("MEAL-9: follows the household's week start", () => {
    // A Sunday-start household's week holding Wednesday 19 November starts on the 16th.
    const sundayWeek = startOfWeek(day("2031-11-19"), 7);
    expect(sundayWeek.toString()).toBe("2031-11-16");
    expect(weekToPlan(sundayWeek, lookup(["2031-11-23"]))?.toString()).toBe("2031-11-30");
  });

  it("MEAL-9: offline, stops at the first week the device doesn't know, so Meals stays on this week", () => {
    // Next week is kept and planned; the one after isn't kept.
    expect(weekToPlan(thisWeek, lookup(["2031-11-24"], ["2031-11-24"]))).toBeNull();
    // Next week is kept and empty.
    expect(weekToPlan(thisWeek, lookup([], ["2031-11-24"]))?.toString()).toBe("2031-11-24");
  });
});
