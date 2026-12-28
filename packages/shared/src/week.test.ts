// week.test.ts: the week starts on the household's day, for every setting, across a month boundary.

import { describe, expect, it } from "vitest";
import { Temporal } from "./temporal";
import { startOfWeek, weekDays } from "./week";

describe("startOfWeek", () => {
  it("finds the week's first day for Sunday, Monday, and Saturday starts", () => {
    const wednesday = Temporal.PlainDate.from("2026-10-14");
    expect(startOfWeek(wednesday, 0).toString()).toBe("2026-10-11");
    expect(startOfWeek(wednesday, 1).toString()).toBe("2026-10-12");
    expect(startOfWeek(wednesday, 6).toString()).toBe("2026-10-10");
    const sunday = Temporal.PlainDate.from("2026-11-01");
    expect(startOfWeek(sunday, 0).toString()).toBe("2026-11-01");
    expect(startOfWeek(sunday, 1).toString()).toBe("2026-10-26");
  });

  it("lists seven days", () => {
    expect(weekDays(Temporal.PlainDate.from("2026-10-12")).map((d) => d.day)).toEqual([
      12, 13, 14, 15, 16, 17, 18,
    ]);
  });
});
