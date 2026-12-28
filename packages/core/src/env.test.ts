// env.test.ts: parsing APP_ENV, KIOSK_MODE, and APP_DB_POOL_SIZE: each has a safe default, and anything unexpected
// fails loudly.

import { describe, expect, it } from "vitest";
import { DEFAULT_DB_POOL_SIZE, getAppEnv, getDbPoolSize, isKioskMode } from "./env";

describe("getAppEnv", () => {
  it("defaults to prod when unset or empty, so development features never turn on by accident", () => {
    expect(getAppEnv(undefined)).toBe("prod");
    expect(getAppEnv("")).toBe("prod");
  });

  it.each(["prod", "dev", "local"] as const)("accepts %s", (value) => {
    expect(getAppEnv(value)).toBe(value);
  });

  it.each(["production", "Local", "test"])("rejects %j", (value) => {
    expect(() => getAppEnv(value)).toThrow(/APP_ENV must be one of prod, dev, local/);
  });
});

describe("isKioskMode", () => {
  it("is on for 1, true, yes, and on, in any case", () => {
    for (const value of ["1", "true", "TRUE", "yes", "On", " on "]) {
      expect(isKioskMode(value)).toBe(true);
    }
  });

  it("is off when unset, empty, or 0, false, no, or off", () => {
    for (const value of [undefined, "", "0", "false", "No", "OFF"]) {
      expect(isKioskMode(value)).toBe(false);
    }
  });

  it("rejects anything else, so a typo can't pick a mode", () => {
    expect(() => isKioskMode("kiosk")).toThrow(/KIOSK_MODE must be/);
  });
});

describe("getDbPoolSize", () => {
  it("is 10 when unset or empty, the size every pool had before the setting", () => {
    expect(DEFAULT_DB_POOL_SIZE).toBe(10);
    expect(getDbPoolSize(undefined)).toBe(10);
    expect(getDbPoolSize("")).toBe(10);
    expect(getDbPoolSize("  ")).toBe(10);
  });

  it("reads a positive whole number, such as a hosted household's small pool", () => {
    expect(getDbPoolSize("2")).toBe(2);
    expect(getDbPoolSize(" 3 ")).toBe(3);
    expect(getDbPoolSize("25")).toBe(25);
  });

  // Each of these would otherwise reach node-postgres as a size it can't use, or read as a different number.
  it.each(["0", "-1", "2.5", "3 connections", "ten", "1e2", "0x10", "99999999999999999999"])(
    "rejects %j",
    (value) => {
      expect(() => getDbPoolSize(value)).toThrow(/APP_DB_POOL_SIZE must be a whole number/);
    },
  );
});
