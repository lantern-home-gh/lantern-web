// display-size.ts: how large a photo's display rendition is made: to fit the largest screen it is shown on, as the
// paired displays report them.

// The floor is the 1920 px every rendition had before displays reported: the app's full view shows the same rendition
// on a desktop screen, so a household with only a small display doesn't get softer photos there. The ceiling is 4K:
// beyond it a photo's bytes grow faster than anyone sees (docs/decisions/644-display-renditions.md).

import type { Db, Tx } from "../db";

/** The display rendition's longest edge until a display reports a larger screen, and the least it is ever made. */
export const DEFAULT_DISPLAY_SIZE = 1920;

/** The most a display rendition's longest edge is made, whatever screen is paired. */
export const MAX_DISPLAY_SIZE = 3840;

/** A display's screen as stored: null until it has reported. */
export interface ReportedScreen {
  readonly screenWidth: number | null;
  readonly screenHeight: number | null;
}

/**
 * The display rendition's size for a set of screens: the longest edge among them, within the floor and the ceiling.
 * Rotation doesn't matter, as a portrait screen's long edge is its height.
 *
 * @param screens - The screens of the displays that count; those not yet reported are passed over.
 * @returns The square, in pixels, that a display rendition fits within (never enlarging the photo).
 */
export function renditionSizeFor(screens: Iterable<ReportedScreen>): number {
  let largest = DEFAULT_DISPLAY_SIZE;
  for (const { screenWidth, screenHeight } of screens) {
    largest = Math.max(largest, screenWidth ?? 0, screenHeight ?? 0);
  }
  return Math.min(largest, MAX_DISPLAY_SIZE);
}

/**
 * The display rendition's size now: sized for the largest paired display that hasn't been revoked, read at the start
 * of each Immich sync. A photo cut to a smaller size is made again at this one by the sync (#664); Lantern doesn't
 * keep originals, so that downloads it again (docs/decisions/644-display-renditions.md).
 *
 * @param db - The database client or a transaction.
 * @returns The square, in pixels, the next display rendition fits within.
 */
export async function displayRenditionSize(db: Db | Tx): Promise<number> {
  const screens = await db.device.findMany({
    where: { revokedAt: null, screenWidth: { not: null } },
    select: { screenWidth: true, screenHeight: true },
  });
  return renditionSizeFor(screens);
}
