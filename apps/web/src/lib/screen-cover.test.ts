// screen-cover.test.ts: the keyboard counts as up at once when a field gets the focus, and down only a moment after no
// field has it.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KEYBOARD_DOWN_DELAY_MS, keyboardWatch } from "./screen-cover";

describe("keyboardWatch", () => {
  let typing = false;
  beforeEach(() => {
    vi.useFakeTimers();
    typing = false;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("APP-2: is up at once when a field gets the focus, and down only after the delay once it leaves", () => {
    const watch = keyboardWatch(() => typing);
    const changes = vi.fn();
    watch.subscribe(changes);
    typing = true;
    watch.focusMoved();
    expect(watch.read()).toBe(true);
    typing = false;
    watch.focusMoved();
    vi.advanceTimersByTime(KEYBOARD_DOWN_DELAY_MS - 1);
    expect(watch.read()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(watch.read()).toBe(false);
    expect(changes).toHaveBeenCalledTimes(2);
  });

  // #1926: the room under the screen came back at a button's pointerdown, so the button moved before its pointerup and
  // the press was lost; it must stay put until the press is over.
  it("APP-2: stays up while a press takes the focus from a field to a button, until the delay", () => {
    const watch = keyboardWatch(() => typing);
    typing = true;
    watch.focusMoved();
    typing = false;
    watch.focusMoved(); // focusout, then focusin on the button
    watch.focusMoved();
    vi.advanceTimersByTime(100); // the press ends
    expect(watch.read()).toBe(true);
    vi.advanceTimersByTime(KEYBOARD_DOWN_DELAY_MS);
    expect(watch.read()).toBe(false);
  });

  it("APP-2: never counts as down while the focus moves from field to field", () => {
    const watch = keyboardWatch(() => typing);
    const changes = vi.fn();
    watch.subscribe(changes);
    typing = true;
    watch.focusMoved();
    typing = false;
    watch.focusMoved();
    typing = true;
    watch.focusMoved();
    vi.advanceTimersByTime(KEYBOARD_DOWN_DELAY_MS * 2);
    expect(watch.read()).toBe(true);
    expect(changes).toHaveBeenCalledTimes(1);
  });
});
