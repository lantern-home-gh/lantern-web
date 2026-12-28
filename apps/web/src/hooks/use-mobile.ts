// use-mobile.ts: whether the window is narrower than md, for the sidebar's switch to a sheet (shadcn/ui's hook, on
// Lantern's media query hook).
"use client";

import { useMediaQuery } from "@/lib/use-media-query";

/**
 * Whether the window is under md (768 px) wide.
 *
 * @returns True on a phone-sized window; false on the server.
 */
export function useIsMobile(): boolean {
  return useMediaQuery("(max-width: 47.99rem)");
}
