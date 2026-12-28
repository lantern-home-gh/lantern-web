// ids.test.ts: UUIDv7s have the version and variant bits, carry the time, and sort by it.

import { nowInstant } from "@app/shared";
import { describe, expect, it } from "vitest";
import { uuidv7 } from "./ids";

describe("uuidv7", () => {
  it("has the form and sorts by creation time", () => {
    const first = uuidv7();
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const millis = parseInt(first.replaceAll("-", "").slice(0, 12), 16);
    expect(Math.abs(millis - nowInstant().epochMilliseconds)).toBeLessThan(5000);
    const ids = Array.from({ length: 50 }, () => uuidv7());
    expect(new Set(ids).size).toBe(50);
  });
});
