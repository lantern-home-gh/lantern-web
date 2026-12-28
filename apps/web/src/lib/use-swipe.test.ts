// use-swipe.test.ts: which drags count as a page swipe (SPEC Section 8.4): far enough, and more sideways than up or
// down, so scrolling the grid never pages it.

import { describe, expect, it } from "vitest";
import { SWIPE_DISTANCE, swipeDirection } from "./use-swipe";

describe("swipeDirection", () => {
  it.each<[number, number, "left" | "right" | null]>([
    [-SWIPE_DISTANCE, 0, "left"],
    [SWIPE_DISTANCE + 20, 10, "right"],
    [SWIPE_DISTANCE - 1, 0, null],
    [-(SWIPE_DISTANCE + 10), SWIPE_DISTANCE + 40, null],
  ])("a drag of %s by %s is %s", (dx, dy, direction) => {
    expect(swipeDirection(dx, dy)).toBe(direction);
  });
});
