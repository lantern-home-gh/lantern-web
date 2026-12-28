// password-failure.test.ts: More → Password words too many tries by the plan's wait.

import { describe, expect, it } from "vitest";
import { failureKey } from "./password-failure";

describe("failureKey", () => {
  // #2007: a self-hosted install waits seconds, so it never says minutes; nor before the household has loaded.
  it("words too many tries as seconds self-hosted or with no plan known, and minutes hosted", () => {
    expect(failureKey("rate_limited", "self")).toBe("rate_limited");
    expect(failureKey("rate_limited", undefined)).toBe("rate_limited");
    expect(failureKey("rate_limited", "free")).toBe("rate_limited_hosted");
    expect(failureKey("rate_limited", "full")).toBe("rate_limited_hosted");
  });

  it("keeps the other refusals, and anything else as a plain failure", () => {
    expect(failureKey("wrong_password", "full")).toBe("wrong_password");
    expect(failureKey("common_password", "self")).toBe("common_password");
    expect(failureKey("internal", "self")).toBe("failed");
    expect(failureKey(undefined, undefined)).toBe("failed");
  });
});
