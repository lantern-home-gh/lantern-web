// seen.ts: which photos are new on this device: those added since it last opened Photos, kept per device in
// localStorage, so a display and each phone mark what's new to them (docs/decisions/596-photos-screen.md).

import { Temporal } from "@app/shared";

/** Where this device keeps when it last opened Photos. */
const SEEN_KEY = "lantern.photos.seen";

/**
 * When this device last opened Photos.
 *
 * @returns The instant, or null on the first visit, or where storage can't be read.
 */
export function readSeen(): Temporal.Instant | null {
  try {
    const stored = window.localStorage.getItem(SEEN_KEY);
    return stored === null ? null : Temporal.Instant.from(stored);
  } catch {
    return null;
  }
}

/**
 * Notes that this device has opened Photos now. Side effect: writes localStorage, where it can.
 *
 * @param now - Now.
 */
export function markSeen(now: Temporal.Instant): void {
  try {
    window.localStorage.setItem(SEEN_KEY, now.toString());
  } catch {
    // A private window or blocked storage: nothing is marked new next time, which is no harm.
  }
}

/**
 * Whether a photo is new to this device: added after its last visit. On a first visit nothing is, since every photo
 * would be.
 *
 * @param addedAt - When the photo was added.
 * @param seen - When the device last opened Photos, as it was when this visit began.
 * @returns True for a new photo.
 */
export function isNewSince(addedAt: Temporal.Instant, seen: Temporal.Instant | null): boolean {
  return seen !== null && Temporal.Instant.compare(addedAt, seen) > 0;
}
