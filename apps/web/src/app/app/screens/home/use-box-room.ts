// use-box-room.ts: the room a Home card has for a part of its content, from that part's top to the card body's foot,
// measured as drawn, with a hidden probe's sizes beside it, so a card fills its box at every size, scale, and text size.

// #1814, #1815 (docs/decisions/1797-dashboard-layout.md, "The agenda fills its box", "The large grocery card").
"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { NO_ROOM, settleRoom } from "./settle-room";

/** The room measured, and what the caller read from its probe, in the same screen pixels. */
export interface BoxRoom<Probe> {
  /** From the measured part's top to the body's foot, above its fade. */
  readonly room: number;
  readonly probe: Probe;
}

/**
 * Whether two probe readings are the same: every size within half a pixel, so a reading that hasn't moved keeps the
 * state it had.
 *
 * @param a - One reading.
 * @param b - The other.
 * @returns Whether they match.
 */
function sameProbe(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 0.5;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return a === b;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => sameProbe(left[key], right[key]))
  );
}

/**
 * The room under a part of a card's content, measured on Home's grid.
 *
 * On the grid a card's body has a fixed height and scrolls inside (`.home-body`, `overflow-y: auto`): there the room
 * runs from the top of the element given to `fitRef` to the body's foot, less its fade, and the caller reads the
 * sizes it needs from a hidden probe drawn in its own styles. Every length comes from `getBoundingClientRect`, in
 * screen pixels, so Home's zoom and a display's text size count as drawn; the fade's padding is the one length read as
 * CSS, so it's scaled by the body's drawn height over its CSS height. Stacked (a phone, a display in portrait), the
 * body is its natural height, with no box to fill, and the answer is null, for the caller's estimate.
 *
 * NOTE: measured in a layout effect, through a ResizeObserver on the body, the content above the measured part (its
 * previous sibling), and the probe, so a card resized, the content above changing, or the text size changing measure
 * again before the next paint. What the caller shows inside the measured part never changes its room (its top and the
 * body's foot), so it settles; even so, the state changes only when the room or the probe does, and a room flipping
 * between two heights keeps the smaller (`settleRoom`, #1824), so no card can keep re-rendering itself.
 *
 * @param readProbe - Reads the sizes the caller needs from its probe; a stable function, as a module's own is.
 * @returns A ref for the measured part, a ref for the probe inside it, and the room with the probe's sizes, or null
 *   where there's no box to measure.
 */
export function useBoxRoom<Probe>(readProbe: (probe: HTMLElement) => Probe): {
  readonly fitRef: (element: HTMLElement | null) => void;
  readonly probeRef: RefObject<HTMLDivElement | null>;
  readonly measured: BoxRoom<Probe> | null;
} {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<BoxRoom<Probe> | null>(null);
  const settled = useRef(NO_ROOM);
  useLayoutEffect(() => {
    if (element === null) return undefined;
    settled.current = NO_ROOM;
    const body = element.closest<HTMLElement>(".home-body");
    const measure = () => {
      const probe = probeRef.current;
      if (body === null || probe === null || getComputedStyle(body).overflowY !== "auto") {
        setMeasured(null);
        return;
      }
      const box = body.getBoundingClientRect();
      const zoom = body.clientHeight > 0 ? box.height / body.clientHeight : 1;
      const fade = (Number.parseFloat(getComputedStyle(body).paddingBottom) || 0) * zoom;
      const top = element.getBoundingClientRect().top + body.scrollTop * zoom;
      const step = settleRoom(settled.current, box.bottom - fade - top, performance.now());
      settled.current = step.state;
      const room = step.state.room ?? 0;
      const read = readProbe(probe);
      setMeasured((before) =>
        before !== null && !step.changed && sameProbe(before.probe, read)
          ? before
          : { room, probe: read },
      );
    };
    const observer = new ResizeObserver(measure);
    for (const watched of [body, element.previousElementSibling, probeRef.current]) {
      if (watched !== null) observer.observe(watched);
    }
    return () => {
      observer.disconnect();
    };
  }, [element, readProbe]);
  return { fitRef: setElement, probeRef, measured };
}
