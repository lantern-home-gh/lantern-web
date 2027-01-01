// image-retry.ts: has the images that failed to load ask for themselves again once that may help: Lantern can be reached
// again, or something happened to the photos or to Immich.

// An image asks once and then shows its placeholder for as long as its screen does, which on a wall display that never
// reloads is for good. docs/decisions/2161-viewer-ahead-and-retries.md says when they ask again, and why not by a timer.
"use client";

import { useEffect, useRef } from "react";
import { forgetMedia } from "./kept-media";

/**
 * The least time between two rounds. An Immich sync announces its new photos one by one, and without this an image that
 * is gone for good would be asked for with each.
 */
export const RETRY_GAP_MS = 60_000;

/** What each failed image on screen does to ask again. */
const failed = new Set<() => void>();
/** Runs while the last round is under {@link RETRY_GAP_MS} old. */
let gap: ReturnType<typeof setTimeout> | null = null;
/** Something more happened during the gap, so one more round follows it. */
let again = false;

/**
 * Has every failed image on screen ask for itself once more, unless a round was under {@link RETRY_GAP_MS} ago; then
 * they ask once when the gap is over, however often this is called meanwhile. An image that fails again waits for the
 * next call.
 *
 * Side effects: the images' requests; one timer.
 */
export function retryFailedImages(): void {
  if (gap !== null) {
    again = true;
    return;
  }
  // Nothing to ask for, so nothing to hold up a round that has.
  if (failed.size === 0) return;
  for (const ask of [...failed]) ask();
  gap = setTimeout(() => {
    gap = null;
    if (!again) return;
    again = false;
    retryFailedImages();
  }, RETRY_GAP_MS);
}

/**
 * Counts an image as failed.
 *
 * @param ask - Asks for it again.
 * @returns Stops counting it.
 */
export function waitForRetry(ask: () => void): () => void {
  failed.add(ask);
  return () => {
    failed.delete(ask);
  };
}

/**
 * Has an image ask for itself again at the next {@link retryFailedImages}, for as long as it's failed and on screen.
 *
 * @param failedSrc - The address that failed; null while it hasn't.
 * @param retry - Loads it again.
 *
 * Side effects: before asking again, drops the stored copy of it, if there is one: it's the copy that didn't draw, and
 * it would be given again.
 */
export function useImageRetry(failedSrc: string | null, retry: () => void): void {
  const retryRef = useRef(retry);
  useEffect(() => {
    retryRef.current = retry;
  });
  useEffect(() => {
    if (failedSrc === null) return undefined;
    let waiting = true;
    const stop = waitForRetry(() => {
      void forgetMedia([failedSrc]).then(() => {
        // Gone from the screen, or showing another picture by now.
        if (waiting) retryRef.current();
      });
    });
    return () => {
      waiting = false;
      stop();
    };
  }, [failedSrc]);
}
