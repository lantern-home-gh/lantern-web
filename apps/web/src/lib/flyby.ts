// flyby.ts: when a holiday's fly-by crosses the screen: three quick taps, the holiday's word typed, or the holiday's
// own times. Pure, so the rules are tested apart from the screens.

import type { Holiday, Temporal } from "@app/shared";

/** How many taps in a row send the fly-by. */
export const FLYBY_TAPS = 3;

/** How close together those taps must come: each within this many milliseconds of the first. */
export const FLYBY_TAP_WINDOW_MS = 2_000;

/** A day of the year when a holiday's fly-by crosses a display by itself, on each of the hours given. */
export interface FlybyTimes {
  readonly month: number;
  readonly day: number;
  readonly hours: readonly number[];
}

/** A holiday's easter egg: the word that sends it when typed on Home in the app, and its own times on a display. */
export interface FlybyRules {
  readonly word: string;
  readonly times: readonly FlybyTimes[];
}

/**
 * Each holiday's easter egg (THM-5). A holiday added to `HOLIDAY_MODES` needs its rules here before it builds.
 * Winter's sleigh answers to "sleigh" and flies by itself on the evening of 24 December, 17:00 to 20:00.
 */
export const FLYBYS: Readonly<Record<Holiday, FlybyRules>> = {
  winter: { word: "sleigh", times: [{ month: 12, day: 24, hours: [17, 18, 19, 20] }] },
};

/**
 * Takes one tap and says whether it completes three within the window. The taps kept are only those still inside
 * the window, so a slow fourth tap starts a new count rather than firing late, and a tap that fires clears the count,
 * so a fourth quick tap doesn't send another at once.
 *
 * @param taps - The times of the taps so far, in milliseconds, oldest first.
 * @param at - This tap's time, in milliseconds.
 * @returns The taps to keep, and whether the fly-by goes.
 */
export function stepTaps(
  taps: readonly number[],
  at: number,
): { readonly taps: readonly number[]; readonly fire: boolean } {
  const kept = [...taps.filter((tap) => at - tap < FLYBY_TAP_WINDOW_MS), at];
  return kept.length >= FLYBY_TAPS ? { taps: [], fire: true } : { taps: kept, fire: false };
}

/**
 * Takes one key and says whether the keys typed so far end with the word, ignoring case. Only single characters count;
 * any other key (Enter, an arrow, Shift on its own) leaves what was typed as it is, but a modifier held with a key, as
 * in a shortcut, starts the word again.
 *
 * @param typed - The last few characters typed, lowercase.
 * @param key - The key's `KeyboardEvent.key`.
 * @param modified - Whether Ctrl, Alt, or Meta was held.
 * @param word - The holiday's word, lowercase.
 * @returns The characters to keep, never longer than the word, and whether the fly-by goes.
 */
export function stepTyped(
  typed: string,
  key: string,
  modified: boolean,
  word: string,
): { readonly typed: string; readonly fire: boolean } {
  if (modified) return { typed: "", fire: false };
  if (key.length !== 1) return { typed, fire: false };
  const next = (typed + key.toLowerCase()).slice(-word.length);
  return next === word ? { typed: "", fire: true } : { typed: next, fire: false };
}

/**
 * Whether a holiday's fly-by is due over a display by itself: the first minute of one of its hours on one of its days,
 * on the household's clock. The key names that hour, so a screen that sees the same minute twice (a render, a tab
 * coming back) sends it once.
 *
 * @param holiday - The holiday chosen.
 * @param now - Now, in the household's zone.
 * @returns The hour's key, such as `2026-12-24T17`, or null when it isn't due.
 */
export function flybyDue(holiday: Holiday, now: Temporal.ZonedDateTime): string | null {
  if (now.minute !== 0) return null;
  const due = FLYBYS[holiday].times.some(
    (time) => time.month === now.month && time.day === now.day && time.hours.includes(now.hour),
  );
  return due ? `${now.toPlainDate().toString()}T${String(now.hour)}` : null;
}
