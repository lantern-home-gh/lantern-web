// attempt-limiter.test.ts: the per-key attempt limiter stays within its limit and keeps a bounded number of keys.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { AttemptLimiter } from "./elevation";

const T0 = Temporal.Instant.from("2031-05-01T10:00:00Z");

describe("AttemptLimiter", () => {
  it("allows a key its limit in a window, and again once the window slides", () => {
    const limiter = new AttemptLimiter(2, 60);
    expect([1, 2, 3].map((second) => limiter.allow("a", T0.add({ seconds: second })))).toEqual([
      true,
      true,
      false,
    ]);
    expect(limiter.allow("a", T0.add({ seconds: 63 }))).toBe(true);
  });

  // The public feed route and app tokens limit what a stranger types, and every key was kept for good (#1354).
  it("keeps a bounded number of keys under many distinct ones, dropping expired keys first", () => {
    const limiter = new AttemptLimiter(5, 60);
    for (let index = 0; index < 25_000; index += 1) {
      limiter.allow(`key-${String(index)}`, T0.add({ milliseconds: index }));
    }
    expect(limiter.size).toBeLessThanOrEqual(10_000);
    // Two minutes on, every earlier key has expired: once the map fills again, they all go and the live ones stay.
    const later = T0.add({ minutes: 2 });
    let added = 0;
    while (limiter.size < 10_000) {
      limiter.allow(`late-${String(added)}`, later);
      added += 1;
    }
    limiter.allow("one-more", later);
    expect(limiter.size).toBe(added + 1);
    expect(limiter.allow("late-0", later)).toBe(true);
  });
});
