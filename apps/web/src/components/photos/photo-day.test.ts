// photo-day.test.ts: a photo's day, which names one without a caption, is when it was taken on the household's clock.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { photoDay, photoDayFormat } from "./photo-day";

describe("photoDay", () => {
  const format = photoDayFormat("en-GB", "America/Los_Angeles");
  const added = Temporal.Instant.from("2031-08-01T12:00:00Z");

  it("is the day it was taken", () => {
    const takenAt = Temporal.Instant.from("2031-07-04T18:00:00Z");
    expect(photoDay({ takenAt, createdAt: added }, format)).toBe("4 July 2031");
  });

  // Taken at 9 pm in Los Angeles, which is already the next day in UTC: named for the household's day, not UTC's.
  it("keeps the household's day for a photo taken late in the evening", () => {
    const takenAt = Temporal.Instant.from("2031-07-05T04:00:00Z");
    expect(photoDay({ takenAt, createdAt: added }, format)).toBe("4 July 2031");
  });

  it("falls back to the day it was added when its EXIF doesn't say", () => {
    expect(photoDay({ takenAt: null, createdAt: added }, format)).toBe("1 August 2031");
  });
});
