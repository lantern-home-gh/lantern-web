// date-param.test.ts: the day in a screen's URL: read leniently, left out for today, and carried on to another page.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { DATE_PARAM, parseDateParam, setDateParam, withDateParam } from "./date-param";

describe("the date parameter", () => {
  const today = Temporal.PlainDate.from("2032-02-11");

  it("reads a day, and nothing from a missing or unreadable one", () => {
    expect(parseDateParam("2032-02-12")?.toString()).toBe("2032-02-12");
    expect(parseDateParam(null)).toBeNull();
    expect(parseDateParam("soon")).toBeNull();
  });

  it("is set for another day and taken out for today or none", () => {
    const search = new URLSearchParams("view=week");
    setDateParam(search, Temporal.PlainDate.from("2032-02-12"), today);
    expect(search.get(DATE_PARAM)).toBe("2032-02-12");
    setDateParam(search, today, today);
    expect(search.has(DATE_PARAM)).toBe(false);
    setDateParam(search, null, today);
    expect(search.toString()).toBe("view=week");
  });

  // Meal slots' and Template weeks' Week button went back to this week, not the one being planned (#1404).
  it("is carried on to another path, and left off when missing or unreadable", () => {
    expect(withDateParam("/app/meals", new URLSearchParams("date=2032-02-12&x=1"))).toBe(
      "/app/meals?date=2032-02-12",
    );
    expect(withDateParam("/app/meals", new URLSearchParams(""))).toBe("/app/meals");
    expect(withDateParam("/app/meals", new URLSearchParams("date=soon"))).toBe("/app/meals");
  });
});
