// screensaver.test.ts: the screensaver's start rule: the idle time, and each thing that holds it off.

import { describe, expect, it } from "vitest";
import { screensaverDue, type ScreensaverInputs } from "./screensaver";

const IDLE: ScreensaverInputs = {
  enabled: true,
  idleMinutes: 10,
  idleMs: 10 * 60_000,
  hasPhotos: true,
  night: false,
  elevated: false,
  dialogOpen: false,
  keyboardOpen: false,
  keptAwake: false,
};

describe("screensaverDue", () => {
  it("PHO-3: starts once the display has been idle for its minutes, not a moment before", () => {
    expect(screensaverDue(IDLE)).toBe(true);
    expect(screensaverDue({ ...IDLE, idleMs: 10 * 60_000 - 1 })).toBe(false);
    expect(screensaverDue({ ...IDLE, idleMinutes: 1, idleMs: 60_000 })).toBe(true);
  });

  it("PHO-3: never starts while off, or with no photo to show", () => {
    expect(screensaverDue({ ...IDLE, enabled: false })).toBe(false);
    expect(screensaverDue({ ...IDLE, hasPhotos: false })).toBe(false);
  });

  it("PHO-3: waits for night mode, a PIN unlock, an open dialog, and a screen kept awake", () => {
    expect(screensaverDue({ ...IDLE, night: true })).toBe(false);
    expect(screensaverDue({ ...IDLE, elevated: true })).toBe(false);
    expect(screensaverDue({ ...IDLE, dialogOpen: true })).toBe(false);
    expect(screensaverDue({ ...IDLE, keptAwake: true })).toBe(false);
  });

  // Quick add keeps its field focused after Enter, so the keyboard stays up; the slideshow mustn't start over it.
  it("DSP-7: waits while the on-screen keyboard is up", () => {
    expect(screensaverDue({ ...IDLE, keyboardOpen: true })).toBe(false);
  });
});
