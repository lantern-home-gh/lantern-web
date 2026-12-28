// screensaver.ts: when a display's screensaver starts: after its idle minutes without a touch, while there are photos to
// show, and never over night mode, a PIN unlock, an open dialog, the on-screen keyboard, or a screen kept awake.

/** What decides whether the screensaver starts now. */
export interface ScreensaverInputs {
  /** The display's setting. */
  readonly enabled: boolean;
  /** The idle time it waits for, from the display's settings. */
  readonly idleMinutes: number;
  /** How long since the last touch or key, in milliseconds. */
  readonly idleMs: number;
  /** Whether the chosen albums have a photo to show; an empty slideshow would only be a blank screen. */
  readonly hasPhotos: boolean;
  /** Night mode is on: it already covers the display, and its dark screen wins. */
  readonly night: boolean;
  /** An adult's PIN unlock is open: it locks itself after a minute idle, and the screensaver waits for that. */
  readonly elevated: boolean;
  /** A dialog is open: someone was in the middle of something, such as the PIN pad or an editor. */
  readonly dialogOpen: boolean;
  /** The on-screen keyboard is up: someone is typing, and quick add keeps it up between entries. */
  readonly keyboardOpen: boolean;
  /** A screen holds the display awake (cook mode, a routine's steps). */
  readonly keptAwake: boolean;
}

/**
 * Whether the screensaver should start (PHO-3).
 *
 * @param inputs - The display's setting, the idle time, and what holds the screensaver off.
 * @returns True once the display has been idle long enough and nothing holds it off.
 */
export function screensaverDue(inputs: ScreensaverInputs): boolean {
  if (!inputs.enabled || !inputs.hasPhotos) return false;
  if (
    inputs.night ||
    inputs.elevated ||
    inputs.dialogOpen ||
    inputs.keyboardOpen ||
    inputs.keptAwake
  ) {
    return false;
  }
  return inputs.idleMs >= inputs.idleMinutes * 60_000;
}
