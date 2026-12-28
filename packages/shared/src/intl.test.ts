// intl.test.ts: the time zone and locale validators accept what browsers report and refuse offsets and typos.

import { describe, expect, it } from "vitest";
import { isLocale, isTimeZone, localeSchema, timeZoneSchema } from "./intl";

describe("isTimeZone", () => {
  it("accepts IANA zones, including three-part names and UTC", () => {
    for (const zone of ["Europe/London", "America/Argentina/Buenos_Aires", "Etc/GMT+1", "UTC"]) {
      expect(isTimeZone(zone), zone).toBe(true);
    }
  });

  // A fixed offset has no DST rules, so a household on one would drift in summer.
  it("refuses offsets, abbreviations, typos, and the empty string", () => {
    for (const zone of ["+01:00", "GMT", "BST", "Europe/Londn", "", "Europe"]) {
      expect(isTimeZone(zone), zone).toBe(false);
    }
    expect(timeZoneSchema.safeParse("+01:00").success).toBe(false);
    expect(timeZoneSchema.safeParse("Europe/London").success).toBe(true);
  });
});

describe("isLocale", () => {
  it("accepts language tags with and without a region or script", () => {
    for (const tag of ["en", "en-GB", "pt-BR", "zh-Hant-TW", "sr-Latn"]) {
      expect(isLocale(tag), tag).toBe(true);
    }
  });

  it("refuses malformed tags", () => {
    for (const tag of ["", "en_GB", "e", "en-", "en--GB"]) {
      expect(isLocale(tag), tag).toBe(false);
    }
    expect(localeSchema.safeParse("en-GB").success).toBe(true);
  });
});
