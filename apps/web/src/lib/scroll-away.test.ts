// scroll-away.test.ts: the rule for sliding the native bar and the quick-add button away as the screen scrolls.

import { describe, expect, it } from "vitest";
import { nextScrollAway, scrolledTop } from "./scroll-away";

describe("nextScrollAway", () => {
  /**
   * Runs scroll positions through the rule from the top.
   *
   * @param tops - The positions in turn.
   * @returns Whether things were away after each.
   */
  function run(tops: readonly number[]): boolean[] {
    let state = { away: false, anchor: 0 };
    return tops.map((top) => {
      state = nextScrollAway(state, top);
      return state.away;
    });
  }

  it("slides away once scrolled down past the threshold, and comes back once scrolled up as far", () => {
    expect(run([20, 60, 90, 300, 290, 280, 270, 250])).toEqual([
      false,
      true,
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  // A finger's jitter mid-page mustn't flicker them.
  it("ignores small moves either way, measuring from the furthest point", () => {
    expect(run([100, 120, 110, 130, 128, 140])).toEqual([true, true, true, true, true, true]);
    expect(run([100, 400, 390, 380, 395, 370])).toEqual([true, true, true, true, true, false]);
  });

  it("always shows near the top", () => {
    expect(run([200, 30])).toEqual([true, false]);
  });
});

describe("scrolledTop", () => {
  // iOS's rubber band takes a scroller past its end and back; the way back mustn't read as a scroll up.
  it("holds the position within the scroller's range", () => {
    expect(scrolledTop({ scrollTop: 300, scrollHeight: 1000, clientHeight: 600 })).toBe(300);
    expect(scrolledTop({ scrollTop: 460, scrollHeight: 1000, clientHeight: 600 })).toBe(400);
    expect(scrolledTop({ scrollTop: -30, scrollHeight: 1000, clientHeight: 600 })).toBe(0);
  });
});
