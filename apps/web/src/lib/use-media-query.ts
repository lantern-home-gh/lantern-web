// use-media-query.ts: whether a CSS media query matches, kept current as the window changes, for layouts that differ
// in structure rather than style (the phone's agenda instead of day columns).

"use client";

import { useSyncExternalStore } from "react";

/**
 * Subscribes to a media query.
 *
 * @param query - A media query, such as `(min-width: 48rem)`.
 * @returns Whether it matches; `false` on the server, where there is no window.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => {
        list.removeEventListener("change", onChange);
      };
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
