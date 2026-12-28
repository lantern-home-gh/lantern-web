// use-days-that-fit.ts: how many days of the week ahead Home's agenda card has room for under Today, measured in its
// box as it's drawn, so the card fills its box at every size, scale, and text size.

// #1814 (docs/decisions/1797-dashboard-layout.md, "The agenda fills its box"). A row of the grid is about two lines
// of the week ahead, so counting days in rows left half of every card empty; measuring counts them in their own lines.
"use client";

import type { RefObject } from "react";
import { daysThatFit } from "./capacity";
import { useBoxRoom } from "./use-box-room";

/**
 * The week ahead's heading and one line, from its probe: the line is its one `li`, the heading the rest.
 *
 * @param probe - The probe, a week ahead of one day.
 * @returns Their heights.
 */
function weekAheadSizes(probe: HTMLElement): { readonly heading: number; readonly line: number } {
  const line = probe.querySelector("li")?.getBoundingClientRect().height ?? 0;
  return { heading: probe.getBoundingClientRect().height - line, line };
}

/**
 * The days of the week ahead that fit under Today in the card's box: on Home's grid, the room under Today divided into
 * the heading and whole lines, each taken from a hidden probe of one day drawn in the week ahead's own styles
 * (`useBoxRoom`); stacked, the estimate.
 *
 * @param estimate - The days to show where the box can't be measured (`agendaDaysAhead` of the card's rows).
 * @returns A ref for the element holding the week ahead (its previous sibling being Today), a ref for the probe inside
 *   it, and the days to show.
 */
export function useDaysThatFit(estimate: number): {
  readonly fitRef: (element: HTMLElement | null) => void;
  readonly probeRef: RefObject<HTMLDivElement | null>;
  readonly days: number;
} {
  const { fitRef, probeRef, measured } = useBoxRoom(weekAheadSizes);
  return {
    fitRef,
    probeRef,
    days:
      measured === null
        ? estimate
        : daysThatFit(measured.room, measured.probe.heading, measured.probe.line),
  };
}
