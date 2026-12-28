// step-keys.test.ts: the arrow keys step through a sequence as a swipe does, and stop at either end.

import { describe, expect, it } from "vitest";
import { arrowStep } from "./step-keys";

describe("arrowStep", () => {
  // Cook mode offered only swipes and its buttons, so the arrow keys did nothing on a desktop (#1404).
  it("MEAL-6: moves on with ArrowRight and back with ArrowLeft", () => {
    expect(arrowStep("ArrowRight", 1, 4)).toBe(2);
    expect(arrowStep("ArrowLeft", 1, 4)).toBe(0);
  });

  it("stays put past either end, and for any other key", () => {
    expect(arrowStep("ArrowLeft", 0, 4)).toBeNull();
    expect(arrowStep("ArrowRight", 3, 4)).toBeNull();
    expect(arrowStep("ArrowDown", 1, 4)).toBeNull();
    expect(arrowStep("Enter", 1, 4)).toBeNull();
  });
});
