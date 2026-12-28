// schedule-time.test.ts: the schedule's cards show times alone within a day and weekdays and dates in words across
// days, measured on the household's clock.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { scheduleTimeFormatter } from "./schedule-time";

const ZONE = "America/Toronto";

/**
 * An instant from a wall-clock time in the test's zone.
 *
 * @param wallClock - The date and time, as `2026-11-02T09:00`.
 * @returns The instant.
 */
const at = (wallClock: string) =>
  Temporal.PlainDateTime.from(wallClock).toZonedDateTime(ZONE).toInstant();

/**
 * Intl's narrow and thin spaces as plain ones, so the expectations don't depend on the ICU version's spacing.
 *
 * @param text - The formatted text.
 * @returns The text with plain spaces.
 */
const plain = (text: string) => text.replace(/[\u00a0\u2009\u202f]/g, " ");

describe("scheduleTimeFormatter", () => {
  const format = scheduleTimeFormatter("en-US", ZONE, "h12");

  it("shows the times alone for an event within one day", () => {
    const text = plain(format(at("2026-11-02T09:00"), at("2026-11-02T10:30")));
    expect(text).toMatch(/^9:00 (AM )?– 10:30 AM$/);
  });

  // The bug: a multi-day event read "11/2/2026, 9:00 AM – 11/5/2026, 10:00 AM" while every other date was in words.
  it("names each end's weekday and date for an event across days", () => {
    const text = plain(format(at("2026-11-02T09:00"), at("2026-11-05T10:00")));
    expect(text).toBe("Mon, Nov 2, 9:00 AM – Thu, Nov 5, 10:00 AM");
    expect(text).not.toMatch(/\d+\/\d+/);
  });

  it("measures the days on the household's clock, not UTC's", () => {
    // 7 to 9 PM in Toronto crosses midnight in UTC but stays one evening at home.
    expect(plain(format(at("2026-11-02T19:00"), at("2026-11-02T21:00")))).toMatch(
      /^7:00 (PM )?– 9:00 PM$/,
    );
    expect(plain(format(at("2026-11-02T22:00"), at("2026-11-03T01:00")))).toBe(
      "Mon, Nov 2, 10:00 PM – Tue, Nov 3, 1:00 AM",
    );
  });

  it("follows the hour cycle", () => {
    const h24 = scheduleTimeFormatter("en-GB", ZONE, "h24");
    expect(plain(h24(at("2026-11-02T09:00"), at("2026-11-02T17:00")))).toMatch(/^09:00 ?– ?17:00$/);
  });
});
