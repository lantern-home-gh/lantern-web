// hold.test.ts: a press on a to-do's check, step by step: a tap, a hold, a press moved away, and a key.

import { describe, expect, it } from "vitest";
import { holdStep, type HoldEvent, type HoldState } from "./hold";

/**
 * Runs a press's events from idle.
 *
 * @param events - What happens, in order.
 * @returns Each step's action.
 */
function press(...events: HoldEvent[]): string[] {
  let state: HoldState = "idle";
  return events.map((event) => {
    const next = holdStep(state, event);
    state = next.state;
    return next.action;
  });
}

describe("holdStep", () => {
  it("LST-8: makes a press let go early a click", () => {
    expect(press("down", "up", "click")).toEqual(["start", "cancel", "click"]);
  });

  // The bug this guards against: the click a browser sends after a hold also checked the to-do, so choosing who did it
  // checked it twice, the second time as the signed-in member.
  it("LST-8: makes a press held through a hold, and ignores the click after it", () => {
    expect(press("down", "timer", "up", "click")).toEqual(["start", "hold", "none", "none"]);
  });

  it("cancels a press moved away before its time, so nothing happens", () => {
    expect(press("down", "leave", "timer")).toEqual(["start", "cancel", "none"]);
  });

  it("clicks for a key, which presses nothing, and starts over after a hold whose click never came", () => {
    expect(press("click")).toEqual(["click"]);
    expect(press("down", "timer", "down", "up", "click")).toEqual([
      "start",
      "hold",
      "start",
      "cancel",
      "click",
    ]);
  });
});
