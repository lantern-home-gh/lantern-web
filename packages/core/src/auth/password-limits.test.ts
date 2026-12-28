// password-limits.test.ts: a self-hosted install's password tries wait seconds, never minutes, and a hosted plan's
// keep their 15 minutes.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { passwordLimiters } from "./password-limits";

const T0 = Temporal.Instant.from("2031-05-01T10:00:00Z");

describe("passwordLimiters", () => {
  // #2007: five wrong passwords in the phone app locked a self-hosted household's sign-in for 15 minutes.
  it("lets a self-hosted install try again 10 seconds after its last try", () => {
    const limiter = passwordLimiters()("self");
    const tries = [0, 1, 2, 3].map((second) =>
      limiter.allow("sam@example.com", T0.add({ seconds: second })),
    );
    expect(tries).toEqual([true, true, true, false]);
    expect(limiter.allow("sam@example.com", T0.add({ seconds: 14 }))).toBe(true);
  });

  it("keeps a hosted plan to five tries in 15 minutes", () => {
    for (const plan of ["free", "full"] as const) {
      const limiter = passwordLimiters()(plan);
      const tries = [0, 1, 2, 3, 4, 5].map((minute) =>
        limiter.allow("sam@example.com", T0.add({ minutes: minute })),
      );
      expect(tries).toEqual([true, true, true, true, true, false]);
      expect(limiter.allow("sam@example.com", T0.add({ minutes: 14 }))).toBe(false);
    }
  });

  it("chooses by APP_PLAN when no plan is given", () => {
    const choose = passwordLimiters();
    const before = process.env.APP_PLAN;
    try {
      delete process.env.APP_PLAN;
      const self = choose();
      process.env.APP_PLAN = "free";
      expect(choose()).not.toBe(self);
      expect(choose("self")).toBe(self);
    } finally {
      if (before === undefined) delete process.env.APP_PLAN;
      else process.env.APP_PLAN = before;
    }
  });
});
