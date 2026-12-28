// dates.test.ts: the Date mappers round-trip instants and calendar dates, and never shift a date through local time.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { fromInstant, fromPlainDate, toInstant, toPlainDate } from "./dates";

describe("instants", () => {
  it("round-trips through a Date at millisecond precision", () => {
    const instant = Temporal.Instant.from("2026-03-29T01:30:00.123Z");

    expect(toInstant(fromInstant(instant)).equals(instant)).toBe(true);
    expect(fromInstant(instant).toISOString()).toBe("2026-03-29T01:30:00.123Z");
  });
});

describe("calendar dates", () => {
  it("writes midnight UTC and reads the ISO date part back", () => {
    const date = Temporal.PlainDate.from("2018-02-28");

    expect(fromPlainDate(date).toISOString()).toBe("2018-02-28T00:00:00.000Z");
    expect(toPlainDate(fromPlainDate(date)).toString()).toBe("2018-02-28");
  });

  // West of Greenwich, midnight UTC is the evening before in local time; a conversion through local time would read
  // the 27th.
  it("keeps the date whatever the process time zone", () => {
    expect(toPlainDate(new Date("2018-02-28T00:00:00.000Z")).toString()).toBe("2018-02-28");
    expect(toPlainDate(new Date("2024-02-29T00:00:00.000Z")).toString()).toBe("2024-02-29");
  });

  // Date.UTC reads a year from 0 to 99 as 1900 to 1999, which saved a birthday typed as 0019-05-03 as 1919-05-03.
  it("keeps a year below 100 as typed", () => {
    const date = Temporal.PlainDate.from("0019-05-03");

    expect(fromPlainDate(date).toISOString()).toBe("0019-05-03T00:00:00.000Z");
    expect(toPlainDate(fromPlainDate(date)).toString()).toBe("0019-05-03");
  });
});
