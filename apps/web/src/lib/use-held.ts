// use-held.ts: a state kept on for a least time, so what it shows can be seen however quickly it's over, as a button's
// spinner is when the server answers at once.
"use client";

import { useEffect, useRef, useState } from "react";

/**
 * How much longer something that came on stays on, once it's over.
 *
 * @param since - When it came on, in ms.
 * @param now - Now, on the same clock.
 * @param least - The least time it stays, in ms.
 * @returns The ms left; 0 once it has been on that long.
 */
export function holdLeft(since: number, now: number, least: number): number {
  return Math.max(0, since + least - now);
}

/**
 * True while `on` is, and until it has been on for a least time.
 *
 * @param on - The state.
 * @param least - The least time, in ms.
 * @returns The state, held.
 */
export function useHeld(on: boolean, least: number): boolean {
  const [held, setHeld] = useState(on);
  // As it comes on, during the render, so it's never a frame late.
  if (on && !held) setHeld(true);
  const sinceRef = useRef(0);
  useEffect(() => {
    if (on) {
      sinceRef.current = performance.now();
      return undefined;
    }
    if (!held) return undefined;
    const timer = setTimeout(
      () => {
        setHeld(false);
      },
      holdLeft(sinceRef.current, performance.now(), least),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [on, held, least]);
  return on || held;
}
