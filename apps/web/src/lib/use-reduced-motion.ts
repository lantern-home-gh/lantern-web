// use-reduced-motion.ts: whether the person has asked for reduced motion, followed as the setting changes.
"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

/**
 * Subscribes to the media query's changes.
 *
 * @param onChange - Called when the setting changes.
 * @returns Unsubscribes.
 */
function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(QUERY);
  query.addEventListener("change", onChange);
  return () => {
    query.removeEventListener("change", onChange);
  };
}

/**
 * Whether `prefers-reduced-motion` is `reduce`, for motion CSS can't hold back on its own, such as a video's autoplay.
 * False while server-rendering, where there is no setting to read.
 *
 * @returns True while reduced motion is asked for.
 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
