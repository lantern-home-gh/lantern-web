// limit.test.ts: the limit on uploaded photos, read from the environment.

import { describe, expect, it } from "vitest";
import { storageLimit } from "./limit";

describe("storageLimit", () => {
  it("HOST-1: is 1 GB on a hosted household, whatever its plan, and none on a self-hosted install", () => {
    expect(storageLimit({})).toBeNull();
    expect(storageLimit({ APP_PLAN: "", APP_STORAGE_LIMIT_MB: "" })).toBeNull();
    for (const plan of ["free", "full", "Full"]) {
      expect(storageLimit({ APP_PLAN: plan })).toBe(1_000_000_000);
    }
  });

  it("HOST-1: is APP_STORAGE_LIMIT_MB's where it's set, and refuses one that isn't a size", () => {
    expect(storageLimit({ APP_STORAGE_LIMIT_MB: "250" })).toBe(250_000_000);
    expect(storageLimit({ APP_PLAN: "full", APP_STORAGE_LIMIT_MB: " 5000 " })).toBe(5_000_000_000);
    // A mistake must not read as no limit.
    for (const value of ["0", "-1", "1.5", "2GB", "1e3"]) {
      expect(() => storageLimit({ APP_STORAGE_LIMIT_MB: value })).toThrow(/APP_STORAGE_LIMIT_MB/);
    }
  });
});
