// night.ts: when night mode covers a display: its schedule, a window from `start` to `end` on the wall clock (one that
// ends before it starts crosses midnight), the sleep button, a tap's minute awake, and screens that keep it awake.

import type { Temporal } from "@app/shared";

export interface NightWindow {
  /** `HH:MM`, inclusive. */
  readonly start: string;
  /** `HH:MM`, exclusive. */
  readonly end: string;
}

/**
 * Whether a wall-clock time falls in the window.
 *
 * @param window - The schedule.
 * @param time - The time in the household zone.
 * @returns `true` during the night; a window whose start equals its end is never night.
 */
export function isNight(window: NightWindow, time: Temporal.PlainTime): boolean {
  const minutes = time.hour * 60 + time.minute;
  const start = minutesOf(window.start);
  const end = minutesOf(window.end);
  if (start === end) return false;
  // 22:00 to 06:30 is "after 22:00 or before 06:30"; 13:00 to 15:00 is "between the two".
  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

/** What decides whether night mode covers the display. */
export interface NightState {
  /** The rail's sleep button was pressed, and no tap has ended it yet. */
  readonly manualSleep: boolean;
  /** The schedule's window holds the time now. */
  readonly scheduledNight: boolean;
  /** A tap in the scheduled night woke the display for a minute. */
  readonly awake: boolean;
  /** A screen is keeping the display awake, as cook mode does. */
  readonly keptAwake: boolean;
}

/**
 * Whether night mode covers the display: never while a screen keeps it awake, since someone is cooking at the counter
 * by it; otherwise after the sleep button, or in the scheduled night unless a tap woke it.
 *
 * @param state - What decides it.
 * @returns Whether the overlay shows.
 */
export function isNightActive(state: NightState): boolean {
  return !state.keptAwake && (state.manualSleep || (state.scheduledNight && !state.awake));
}

/**
 * The state after a tap on the overlay: it ends a manual sleep and, in the scheduled night, wakes the display for its
 * minute, both at once, so one tap is enough after the sleep button in the night as well
 * (docs/decisions/62-kiosk-night.md). Being awake outside the scheduled night changes nothing, and its timer ends it.
 *
 * @param state - What decided night mode before the tap.
 * @returns The same state, woken.
 */
export function wakeNight(state: NightState): NightState {
  return { ...state, manualSleep: false, awake: true };
}

/**
 * Minutes since midnight of an `HH:MM` string.
 *
 * @param text - The time.
 * @returns Minutes; an unreadable string counts as midnight.
 */
function minutesOf(text: string): number {
  const [hours, minutes] = text.split(":").map((part) => Number.parseInt(part, 10));
  if (
    hours === undefined ||
    minutes === undefined ||
    Number.isNaN(hours) ||
    Number.isNaN(minutes)
  ) {
    return 0;
  }
  return hours * 60 + minutes;
}
