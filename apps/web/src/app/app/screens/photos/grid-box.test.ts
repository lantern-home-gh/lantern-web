// grid-box.test.ts: the Photos screen scrolls with the app's frame, under the bottom bar, and in its own box on a display.

import { describe, expect, it } from "vitest";
import { photosLayout } from "./grid-box";

describe("photosLayout", () => {
  // #1782: the column held to the frame's height, with the grid scrolling in a box of its own, stopped the grid short of
  // the bottom bar in the app, the bar's room a blank band under it.
  it("lets the app's screen keep its height, with no scroll box of its own, so the frame scrolls it to the foot", () => {
    const { screen, grid } = photosLayout("app");
    expect(screen).not.toMatch(/min-h-0|flex-1|overflow/);
    expect(grid).toBe("");
  });

  it("holds a display's screen to the tab's height, its grid scrolling in its own box", () => {
    const { screen, grid } = photosLayout("display");
    expect(screen).toContain("min-h-0");
    expect(grid).toContain("overflow-y-auto");
  });
});
