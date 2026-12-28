// held-dialog.ts: what a DialogPresence shows: the dialog given to it, or the last one given while it animates out.

/** What is shown: the dialog's element, or null for none. */
export interface HeldDialog<T> {
  readonly dialog: T | null;
  /** Whether the dialog is no longer given, and is only finishing its exit. */
  readonly leaving: boolean;
  /** Goes up each time a dialog is given while the one before still leaves, so it's mounted as a new one. */
  readonly turn: number;
}

/**
 * What to show after a render that gave a dialog, or none.
 *
 * A dialog given while the last one leaves takes its place at once, as a new one even for the same record: kept, it
 * would open with what was typed into the one just cancelled.
 *
 * @param held - What was shown.
 * @param given - The dialog given now, or null.
 * @returns What to show: `held` itself when nothing changes.
 */
export function holdDialog<T>(held: HeldDialog<T>, given: T | null): HeldDialog<T> {
  if (given === null) {
    return held.dialog === null || held.leaving ? held : { ...held, leaving: true };
  }
  if (given === held.dialog && !held.leaving) return held;
  return { dialog: given, leaving: false, turn: held.leaving ? held.turn + 1 : held.turn };
}

/**
 * What to show once a dialog's exit has finished.
 *
 * @param held - What was shown.
 * @returns Nothing, if the dialog was leaving; otherwise `held` itself, since a dialog still given stays mounted.
 */
export function dropDialog<T>(held: HeldDialog<T>): HeldDialog<T> {
  return held.leaving ? { ...held, dialog: null, leaving: false } : held;
}
