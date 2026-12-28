// box-focus.test.ts: a recipe's delete asks the recipe box for the focus once, and only the next box to mount takes it.

import { describe, expect, it } from "vitest";
import { requestBoxFocus, takeBoxFocus } from "./box-focus";

describe("box focus", () => {
  // The bug this guards against (#1396): deleting a recipe went back to the box with the focus on the page.
  it("is taken once after a delete asks for it, so a later visit to the box leaves the focus alone", () => {
    expect(takeBoxFocus()).toBe(false);
    requestBoxFocus();
    expect(takeBoxFocus()).toBe(true);
    expect(takeBoxFocus()).toBe(false);
  });
});
