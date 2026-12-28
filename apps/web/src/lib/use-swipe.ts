// use-swipe.ts: a horizontal drag read as a page swipe (SPEC Section 8.4), for the calendar now and the meal week
// later; vertical drags are left to scroll.
"use client";

import { useRef, type PointerEvent } from "react";

/** How far, in CSS pixels, a drag must go sideways to count as a swipe. */
export const SWIPE_DISTANCE = 60;

/**
 * Which way a drag swiped, if it did: far enough sideways, and more sideways than up or down.
 *
 * @param dx - The horizontal distance moved.
 * @param dy - The vertical distance moved.
 * @returns The direction the content moved, or null for no swipe.
 */
export function swipeDirection(dx: number, dy: number): "left" | "right" | null {
  if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy)) return null;
  return dx < 0 ? "left" : "right";
}

/**
 * Pointer handlers that turn a horizontal drag into a swipe.
 *
 * @param onSwipe - Called with the direction the content moved.
 * @returns Props to spread on the swiped element.
 */
export function useSwipe(onSwipe: (direction: "left" | "right") => void) {
  const origin = useRef<{ x: number; y: number } | null>(null);
  return {
    onPointerDown: (event: PointerEvent) => {
      origin.current = { x: event.clientX, y: event.clientY };
    },
    onPointerUp: (event: PointerEvent) => {
      const start = origin.current;
      origin.current = null;
      if (start === null) return;
      const direction = swipeDirection(event.clientX - start.x, event.clientY - start.y);
      if (direction !== null) onSwipe(direction);
    },
  };
}
