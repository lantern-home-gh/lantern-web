// collapse.ts: a panel that eases open and closed, staying mounted through its close so the close shows too.

// The phases: closed (not mounted), opening (mounted, at its closed size, for one frame so the browser has a size to
// ease from), open, and closing (at its closed size, inert, until the transition has had its time, then unmounted).
// Under reduced motion the global rule in globals.css makes the transition all but instant, and the close still
// unmounts after the same time, inert meanwhile, so nothing behaves differently but the motion.
"use client";

import { useEffect, useState } from "react";

/** Where a collapsing panel is. */
export type CollapsePhase = "closed" | "opening" | "open" | "closing";

/** How long a panel takes to close before it's unmounted: the motion token `slow`, 250 ms. */
export const COLLAPSE_MS = 250;

/**
 * The phase a panel moves to when it's asked to be open or closed.
 *
 * @param phase - Where it is.
 * @param open - Whether it's asked to be open.
 * @returns Where it goes: opening from closed or closing, closing from open or opening, else where it is.
 */
export function collapsePhase(phase: CollapsePhase, open: boolean): CollapsePhase {
  if (open) return phase === "closed" || phase === "closing" ? "opening" : phase;
  return phase === "open" || phase === "opening" ? "closing" : phase;
}

/**
 * A collapsing panel's phase, following whether it's asked to be open.
 *
 * @param open - Whether it's asked to be open.
 * @returns Its phase: render it unless `closed`, at its full size while `open`, and inert while `closing`.
 */
export function useCollapse(open: boolean): CollapsePhase {
  const [phase, setPhase] = useState<CollapsePhase>(open ? "open" : "closed");
  const [asked, setAsked] = useState(open);
  // A change of the ask moves the phase during render, as React suggests over an effect for derived state.
  if (asked !== open) {
    setAsked(open);
    setPhase(collapsePhase(phase, open));
  }
  useEffect(() => {
    if (phase === "opening") {
      // One frame at the closed size, then the full size, so the height eases rather than jumping.
      const frame = requestAnimationFrame(() => {
        setPhase("open");
      });
      return () => {
        cancelAnimationFrame(frame);
      };
    }
    if (phase === "closing") {
      const timer = setTimeout(() => {
        setPhase("closed");
      }, COLLAPSE_MS);
      return () => {
        clearTimeout(timer);
      };
    }
    return undefined;
  }, [phase]);
  return phase;
}
