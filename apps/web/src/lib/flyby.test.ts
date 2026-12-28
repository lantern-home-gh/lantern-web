// flyby.test.ts: when a holiday's fly-by crosses the screen: the taps, the typed word, and the holiday's own times.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { flybyDue, stepTaps, stepTyped } from "./flyby";

/**
 * Runs a series of taps through the rule.
 *
 * @param times - Each tap's time, in milliseconds.
 * @returns Whether each tap fired.
 */
function tapAll(times: readonly number[]): boolean[] {
  let taps: readonly number[] = [];
  return times.map((at) => {
    const step = stepTaps(taps, at);
    taps = step.taps;
    return step.fire;
  });
}

/**
 * Types a series of keys through the rule, for the winter word.
 *
 * @param keys - The keys, each a `KeyboardEvent.key`.
 * @returns Whether each key fired.
 */
function typeAll(keys: readonly string[]): boolean[] {
  let typed = "";
  return keys.map((key) => {
    const step = stepTyped(typed, key, false, "sleigh");
    typed = step.typed;
    return step.fire;
  });
}

describe("THM-5: the fly-by's taps", () => {
  it("goes on the third tap within 2 seconds, and a fourth quick tap starts a new count", () => {
    expect(tapAll([0, 400, 900, 1200])).toEqual([false, false, true, false]);
  });

  it("drops taps older than the window, so slow taps never add up", () => {
    expect(tapAll([0, 1500, 2100, 2600])).toEqual([false, false, false, true]);
    expect(tapAll([0, 1000, 2000, 3000])).toEqual([false, false, false, false]);
  });
});

describe("THM-5: the fly-by's word", () => {
  it("goes when the keys end with the word, ignoring case and what came before", () => {
    expect(typeAll(["x", "x", "S", "l", "E", "i", "G", "h"]).at(-1)).toBe(true);
  });

  it("lets other keys pass without breaking the word, but a shortcut starts it again", () => {
    expect(typeAll(["s", "l", "e", "Shift", "i", "g", "h"]).at(-1)).toBe(true);
    const shortcut = stepTyped("slei", "g", true, "sleigh");
    expect(shortcut).toEqual({ typed: "", fire: false });
    expect(stepTyped(shortcut.typed, "h", false, "sleigh").fire).toBe(false);
  });
});

describe("THM-5: winter's own times", () => {
  const at = (iso: string) => Temporal.ZonedDateTime.from(`${iso}[Europe/London]`);

  it("is due in the first minute of each evening hour from 17:00 to 20:00 on 24 December", () => {
    expect(flybyDue("winter", at("2026-12-24T17:00"))).toBe("2026-12-24T17");
    expect(flybyDue("winter", at("2026-12-24T20:00:45"))).toBe("2026-12-24T20");
  });

  it("isn't due past the hour's first minute, outside those hours, or on another day", () => {
    expect(flybyDue("winter", at("2026-12-24T17:01"))).toBeNull();
    expect(flybyDue("winter", at("2026-12-24T16:00"))).toBeNull();
    expect(flybyDue("winter", at("2026-12-24T21:00"))).toBeNull();
    expect(flybyDue("winter", at("2026-12-25T17:00"))).toBeNull();
  });
});
