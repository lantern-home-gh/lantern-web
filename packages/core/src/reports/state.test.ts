// state.test.ts: where reports go, and how the household's setting reads on each plan, answered or not.

import { describe, expect, it } from "vitest";
import { householdReports, reportsActive, reportsStep, reportsUrl } from "./state";

const URL = "https://reports.example.test/";
const unanswered = { reportsOn: true, reportsAnsweredAt: null };
const answeredOff = { reportsOn: false, reportsAnsweredAt: new Date("2026-11-18T20:00:00Z") };
const answeredOn = { reportsOn: true, reportsAnsweredAt: new Date("2026-11-18T20:00:00Z") };

describe("the reports state", () => {
  it("TEL-1: reads an address only when it's http(s), and nothing for unset or empty, the default", () => {
    expect(reportsUrl(undefined)).toBeNull();
    expect(reportsUrl("  ")).toBeNull();
    expect(reportsUrl("ftp://reports.example.test")).toBeNull();
    expect(reportsUrl("not a url")).toBeNull();
    expect(reportsUrl("https://reports.example.test")).toBe(URL);
  });

  it("TEL-1: sends only once answered and on, on a self-hosted or Full install with an address", () => {
    expect(reportsActive(unanswered, "self", URL)).toBe(false);
    expect(reportsActive(answeredOff, "full", URL)).toBe(false);
    expect(reportsActive(answeredOn, "self", URL)).toBe(true);
    expect(reportsActive(answeredOn, "self", null)).toBe(false);
  });

  it("TEL-1: always sends on the free plan, unanswered or off, while there's an address", () => {
    expect(reportsActive(unanswered, "free", URL)).toBe(true);
    expect(reportsActive(answeredOff, "free", URL)).toBe(true);
    expect(reportsActive(answeredOff, "free", null)).toBe(false);
    expect(householdReports(answeredOff, "free", URL)).toEqual({
      available: true,
      alwaysOn: true,
      on: true,
      answered: true,
    });
    // The stored choice stands again on Full.
    expect(householdReports(answeredOff, "full", URL)).toMatchObject({
      on: false,
      alwaysOn: false,
    });
  });

  it("TEL-1: offers the setup step as a choice, as always on, or not at all", () => {
    expect(reportsStep("self", URL)).toBe("ask");
    expect(reportsStep("full", URL)).toBe("ask");
    expect(reportsStep("free", URL)).toBe("always");
    expect(reportsStep("free", null)).toBe("hidden");
  });
});
