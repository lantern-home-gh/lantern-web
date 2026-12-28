// defaults.test.ts: the wizard's pre-filled settings follow the browser's locale and zone and fall back safely.

import { describe, expect, it } from "vitest";
import { detectHouseholdDefaults, timeZoneOptions } from "./defaults";

describe("detectHouseholdDefaults", () => {
  it("reads a British browser as 24-hour, Monday-first, metric", () => {
    expect(detectHouseholdDefaults({ language: "en-GB", timeZone: "Europe/London" })).toEqual({
      timezone: "Europe/London",
      locale: "en-GB",
      timeFormat: "h24",
      weekStart: 1,
      units: "metric",
    });
  });

  it("reads an American browser as 12-hour, Sunday-first, imperial", () => {
    expect(detectHouseholdDefaults({ language: "en-US", timeZone: "America/New_York" })).toEqual({
      timezone: "America/New_York",
      locale: "en-US",
      timeFormat: "h12",
      weekStart: 0,
      units: "imperial",
    });
  });

  // The wizard and Settings offer Monday, Saturday, and Sunday only: a Friday would show as none of them, or as Sunday.
  it("starts a Friday-first locale's week on Sunday, one of the days offered", () => {
    expect(
      detectHouseholdDefaults({ language: "dv-MV", timeZone: "Indian/Maldives" }).weekStart,
    ).toBe(0);
  });

  it("falls back to UTC and English for values it can't use", () => {
    const defaults = detectHouseholdDefaults({ language: "not a tag!", timeZone: "Mars/Olympus" });

    expect(defaults.timezone).toBe("UTC");
    expect(defaults.locale).toBe("en");
  });
});

describe("timeZoneOptions", () => {
  it("lists the browser's zones sorted, with UTC and the current zone included", () => {
    const options = timeZoneOptions("Europe/Kyiv");

    expect(options).toContain("UTC");
    expect(options).toContain("Europe/Kyiv");
    expect(options).toContain("Europe/London");
    expect(options).toEqual([...options].sort());
  });
});
