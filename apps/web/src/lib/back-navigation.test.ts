// back-navigation.test.ts: a sub-page's way back: the day and member chips carried there and back, and Back going to
// the page that opened it rather than to today's Chores, Recap from Rewards included (#1403).

import { describe, expect, it } from "vitest";
import { backFrom, withCarriedQuery, type Opened } from "./back-navigation";

describe("withCarriedQuery", () => {
  it("CHR-3: carries the day shown and a display's member chips, and nothing else", () => {
    expect(withCarriedQuery("/app/chores/all", "?date=2031-03-12&add=1")).toBe(
      "/app/chores/all?date=2031-03-12",
    );
    expect(withCarriedQuery("/display/chores/recap", "?members=a%2Cb&date=2031-03-12")).toBe(
      "/display/chores/recap?date=2031-03-12&members=a%2Cb",
    );
  });

  it("leaves the path bare on today with everyone shown", () => {
    expect(withCarriedQuery("/app/chores", "")).toBe("/app/chores");
    expect(withCarriedQuery("/app/chores", "?add=1")).toBe("/app/chores");
  });
});

describe("backFrom", () => {
  const rewards: Opened = { from: "/app/chores?date=2031-03-10", to: "/app/chores/rewards" };
  const recap: Opened = { from: "/app/chores/rewards", to: "/app/chores/recap" };

  it("CHR-3: goes back to the page that opened this one, Recap to Rewards and Rewards to its day", () => {
    expect(backFrom([rewards, recap], "/app/chores/recap")).toEqual({
      opener: "/app/chores/rewards",
      left: [rewards],
    });
    expect(backFrom([rewards], "/app/chores/rewards")).toEqual({
      opener: "/app/chores?date=2031-03-10",
      left: [],
    });
  });

  // The browser's own Back from Recap leaves Rewards showing with Recap still remembered above it.
  it("finds the page shown below pages left with the browser's Back", () => {
    expect(backFrom([rewards, recap], "/app/chores/rewards")).toEqual({
      opener: "/app/chores?date=2031-03-10",
      left: [],
    });
  });

  it("has no opener for a page not opened from another, as after a reload", () => {
    expect(backFrom([], "/app/chores/recap")).toEqual({ opener: null, left: [] });
    expect(backFrom([rewards], "/app/chores/recap?date=2031-03-10").opener).toBeNull();
  });
});
