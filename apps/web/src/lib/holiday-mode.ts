// holiday-mode.ts: which holiday's decorations show on this screen: the household's holiday mode, unless the person
// has asked for reduced motion.
"use client";

import type { Holiday } from "@app/shared";
import { useHousehold } from "@/lib/queries";
import { useReducedMotion } from "@/lib/use-reduced-motion";

/**
 * The holiday whose decorations show (THM-5): the household's `holidayMode`, off by default and until the household has
 * loaded, and none while `prefers-reduced-motion` is set, since falling snow and a flight across the screen are the
 * motion that setting asks to leave out (`docs/decisions/2002-holiday-mode.md`).
 *
 * @returns The holiday, or null when none shows.
 */
export function useHolidayMode(): Holiday | null {
  const mode = useHousehold().data?.settings.holidayMode ?? "off";
  const reduced = useReducedMotion();
  return mode === "off" || reduced ? null : mode;
}
