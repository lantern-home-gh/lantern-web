// night.test.ts: the night window on the wall clock, including one that crosses midnight, and when night mode covers
// the display: the schedule, the sleep button, a tap's minute awake, and a screen that keeps it awake.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { isNight, isNightActive, wakeNight } from "./night";

/**
 * Whether a time is night for a window.
 *
 * @param start - The window's start.
 * @param end - Its end.
 * @param time - The time.
 * @returns The verdict.
 */
function night(start: string, end: string, time: string): boolean {
  return isNight({ start, end }, Temporal.PlainTime.from(time));
}

describe("isNight", () => {
  it("covers the evening and the early morning for a window that crosses midnight", () => {
    expect(night("22:00", "06:30", "21:59")).toBe(false);
    expect(night("22:00", "06:30", "22:00")).toBe(true);
    expect(night("22:00", "06:30", "23:59")).toBe(true);
    expect(night("22:00", "06:30", "00:00")).toBe(true);
    expect(night("22:00", "06:30", "06:29")).toBe(true);
    expect(night("22:00", "06:30", "06:30")).toBe(false);
    expect(night("22:00", "06:30", "12:00")).toBe(false);
  });

  it("covers the hours between for a window within one day, and nothing for an empty one", () => {
    expect(night("13:00", "15:00", "12:59")).toBe(false);
    expect(night("13:00", "15:00", "13:00")).toBe(true);
    expect(night("13:00", "15:00", "14:59")).toBe(true);
    expect(night("13:00", "15:00", "15:00")).toBe(false);
    expect(night("08:00", "08:00", "08:00")).toBe(false);
  });
});

describe("isNightActive", () => {
  const state = { manualSleep: false, scheduledNight: false, awake: false, keptAwake: false };

  it("covers the display in the scheduled night until a tap wakes it, and after the sleep button", () => {
    expect(isNightActive(state)).toBe(false);
    expect(isNightActive({ ...state, scheduledNight: true })).toBe(true);
    expect(isNightActive({ ...state, scheduledNight: true, awake: true })).toBe(false);
    expect(isNightActive({ ...state, manualSleep: true })).toBe(true);
  });

  // Cook mode at 21:00 on a display whose night starts then: the recipe must stay on screen.
  it("MEAL-6: never covers a display that a screen keeps awake", () => {
    expect(isNightActive({ ...state, scheduledNight: true, keptAwake: true })).toBe(false);
    expect(isNightActive({ ...state, manualSleep: true, keptAwake: true })).toBe(false);
  });
});

describe("wakeNight", () => {
  const state = { manualSleep: false, scheduledNight: false, awake: false, keptAwake: false };

  // Decision 62: one tap ends night mode. After the sleep button during the scheduled night, a tap that only ended the
  // manual sleep left the schedule's overlay up, so a second tap was needed.
  it("DSP-7: one tap wakes a manual sleep during the scheduled night", () => {
    const asleep = { ...state, manualSleep: true, scheduledNight: true };
    expect(isNightActive(asleep)).toBe(true);
    expect(isNightActive(wakeNight(asleep))).toBe(false);
  });

  it("DSP-7: one tap ends a manual sleep outside the night, and wakes the scheduled night", () => {
    expect(isNightActive(wakeNight({ ...state, manualSleep: true }))).toBe(false);
    expect(isNightActive(wakeNight({ ...state, scheduledNight: true }))).toBe(false);
  });
});
