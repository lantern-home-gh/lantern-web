// pinned-page.test.ts: which finger moves inside the app's shell go to the browser, and which are cancelled.

import { describe, expect, it } from "vitest";
import { dragScrolls, type ScrollBox } from "./pinned-page";

/** A screen's frame holding more than it shows. */
const list: ScrollBox = { overflowY: "auto", scrollHeight: 2000, clientHeight: 600 };
/** The shell itself: clipped, so it never scrolls, whatever it holds. */
const shell: ScrollBox = { overflowY: "hidden", scrollHeight: 2000, clientHeight: 800 };

describe("dragScrolls", () => {
  it("cancels an up-and-down move over nothing that scrolls, such as the sidebar's footer (#1172)", () => {
    expect(dragScrolls([shell], 0, -12)).toBe(false);
    expect(dragScrolls([], 2, 12)).toBe(false);
  });

  it("lets a move over a list go to the browser, even past the list's end (#1589)", () => {
    // Before #1589 a move up at the bottom was cancelled, and WebKit then ignored the rest of the touch.
    expect(dragScrolls([list, shell], 0, -12)).toBe(true);
    expect(dragScrolls([list, shell], 0, 12)).toBe(true);
  });

  it("lets sideways moves and no move at all through", () => {
    expect(dragScrolls([shell], 15, 4)).toBe(true);
    expect(dragScrolls([shell], 0, 0)).toBe(true);
  });

  it("doesn't count a list that holds no more than it shows", () => {
    expect(
      dragScrolls([{ overflowY: "auto", scrollHeight: 600, clientHeight: 600 }, shell], 0, -12),
    ).toBe(false);
  });
});
