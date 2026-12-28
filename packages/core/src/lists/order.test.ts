// order.test.ts: where a moved item goes: keys between neighbours, the gap too small to split, and the place an intent
// names when its neighbours have moved or gone.

import { describe, expect, it } from "vitest";
import { MIN_GAP, keyBetween, placeOf } from "./order";

describe("keyBetween", () => {
  it.each<[number | null, number | null, number | null]>([
    [null, null, 0],
    [null, 3, 2],
    [5, null, 6],
    [1, 2, 1.5],
    [-2, -1, -1.5],
    [1, 1 + MIN_GAP / 2, null],
  ])("between %s and %s is %s", (before, after, key) => {
    expect(keyBetween(before, after)).toBe(key);
  });
});

describe("placeOf", () => {
  const others = ["a", "b", "c"];

  it.each([
    [{ afterId: null }, 0],
    [{ afterId: "a" }, 1],
    [{ afterId: "c" }, 3],
    // "After" wins over "before".
    [{ afterId: "a", beforeId: "c" }, 1],
    // The item it was to follow has gone: before the other one, or at the bottom.
    [{ afterId: "x", beforeId: "b" }, 1],
    [{ afterId: "x", beforeId: null }, 3],
    // Both have gone, or no fallback was given: it stays put.
    [{ afterId: "x", beforeId: "y" }, null],
    [{ afterId: "x" }, null],
  ])("LST-3: %j lands at %s", (intent, place) => {
    expect(placeOf(others, intent)).toBe(place);
  });
});
