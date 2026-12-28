// scrolling-ancestor.test.ts: the nearest box an element scrolls in, found by walking up its parents.

import { describe, expect, it } from "vitest";
import { scrollingAncestor } from "./scrolling-ancestor";

/** An element in a chain: its name, its overflow, and its parent. */
interface Fake {
  readonly name: string;
  readonly overflow: string;
  readonly parentElement: Fake | null;
}

/**
 * A chain of elements, from the root down; the last one is returned.
 *
 * @param levels - Each level's name and overflow, the root first.
 * @returns The innermost element.
 * @throws Error for a chain of no levels.
 */
function chain(...levels: [string, string][]): Fake {
  let parent: Fake | null = null;
  for (const [name, overflow] of levels) parent = { name, overflow, parentElement: parent };
  if (parent === null) throw new Error("A chain needs a level.");
  return parent;
}

const overflowOf = (element: Fake) => element.overflow;

describe("scrollingAncestor", () => {
  // #1782: in the app the frame scrolls, so the Photos grid's look-ahead measures from it, not the viewport.
  it("finds the nearest ancestor that scrolls, not the element itself", () => {
    const end = chain(
      ["body", "visible"],
      ["frame", "auto"],
      ["wrapper", "visible"],
      ["grid", "visible"],
      ["end", "auto"],
    );
    expect(scrollingAncestor(end, overflowOf)?.name).toBe("frame");
  });

  it("takes the inner one of two scrolling ancestors, and scroll or overlay as well as auto", () => {
    const nested = chain(["frame", "auto"], ["box", "scroll"], ["end", "visible"]);
    expect(scrollingAncestor(nested, overflowOf)?.name).toBe("box");
    const overlay = chain(["frame", "overlay"], ["end", "visible"]);
    expect(scrollingAncestor(overlay, overflowOf)?.name).toBe("frame");
  });

  it("is null when only the viewport scrolls", () => {
    const none = chain(["body", "visible"], ["clip", "hidden"], ["end", "visible"]);
    expect(scrollingAncestor(none, overflowOf)).toBeNull();
  });
});
