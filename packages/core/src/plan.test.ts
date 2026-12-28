// plan.test.ts: reading APP_PLAN and APP_UPGRADE_URL, and what each plan allows.

import { describe, expect, it } from "vitest";
import { ForbiddenError } from "./errors";
import { assertPlanAllows, getPlan, planAllows, upgradeUrl } from "./plan";

describe("getPlan", () => {
  it("reads unset as self, free and full as themselves, and refuses anything else", () => {
    expect(getPlan(undefined)).toBe("self");
    expect(getPlan("")).toBe("self");
    expect(getPlan("free")).toBe("free");
    expect(getPlan("full")).toBe("full");
    // A typo must not silently pick a plan, least of all a self-hosted one with everything.
    expect(() => getPlan("Free")).toThrow(/APP_PLAN/);
    expect(() => getPlan("pro")).toThrow(/APP_PLAN/);
  });
});

describe("planAllows and assertPlanAllows", () => {
  it("leave AI, photos, and the budget out of the free plan only", () => {
    for (const feature of ["ai", "photos", "budget"] as const) {
      expect(planAllows(feature, "self")).toBe(true);
      expect(planAllows(feature, "full")).toBe(true);
      expect(planAllows(feature, "free")).toBe(false);
      expect(() => {
        assertPlanAllows(feature, "free");
      }).toThrow(ForbiddenError);
    }
    try {
      assertPlanAllows("budget", "free");
    } catch (error) {
      expect(error).toMatchObject({ kind: "forbidden", code: "not_in_plan" });
    }
  });
});

describe("upgradeUrl", () => {
  it("keeps an http(s) address and drops anything else", () => {
    expect(upgradeUrl("https://my.lanternhome.app/account")).toBe(
      "https://my.lanternhome.app/account",
    );
    expect(upgradeUrl(undefined)).toBeNull();
    expect(upgradeUrl("")).toBeNull();
    expect(upgradeUrl("javascript:alert(1)")).toBeNull();
    expect(upgradeUrl("not a url")).toBeNull();
  });
});
