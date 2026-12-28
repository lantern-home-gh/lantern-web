// scroll-away.ts: whether the app's screen is being scrolled down through, for what floats over it to slide away: the
// native bottom bar (#1640) and the quick-add button (docs/decisions/1680-fab-scroll.md).
"use client";

import { useEffect, useState } from "react";

/** Whether things have slid away, and the scroll position their next change is measured from. */
export interface ScrollAway {
  readonly away: boolean;
  /** The lowest position since they came back, or the highest since they slid away. */
  readonly anchor: number;
}

/** Within this many pixels of the screen's top they always show. */
const AWAY_TOP = 40;
/** How far the screen scrolls one way, in pixels, before they change, so a jitter of the finger doesn't flicker them. */
const AWAY_TRAVEL = 24;

/**
 * Whether things have slid away after a scroll, as social apps' bars do: they go once the screen has scrolled down
 * {@link AWAY_TRAVEL} past the lowest point since they came back, and come back once it has scrolled up as far past
 * the highest point since they went, or near the top.
 *
 * @param state - Before the scroll.
 * @param top - The screen's scroll position now.
 * @returns After it.
 */
export function nextScrollAway(state: ScrollAway, top: number): ScrollAway {
  if (top < AWAY_TOP) return { away: false, anchor: top };
  if (state.away) {
    return top < state.anchor - AWAY_TRAVEL
      ? { away: false, anchor: top }
      : { away: true, anchor: Math.max(state.anchor, top) };
  }
  return top > state.anchor + AWAY_TRAVEL
    ? { away: true, anchor: top }
    : { away: false, anchor: Math.min(state.anchor, top) };
}

/**
 * How far down a scroller is, held within its range. iOS's rubber band carries it past either end and back, and the
 * way back from past the end would read as a scroll up, bringing things back at the foot of a screen.
 *
 * @param scroller - The scrolling element's position and sizes.
 * @returns Its scroll position, from 0 to as far as it can scroll.
 */
export function scrolledTop(
  scroller: Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">,
): number {
  const end = Math.max(scroller.scrollHeight - scroller.clientHeight, 0);
  return Math.min(Math.max(scroller.scrollTop, 0), end);
}

/**
 * Whether the screen is being scrolled down through, by {@link nextScrollAway}: the screen's frame
 * (`[data-screen-frame]`), or any element inside it that scrolls up and down, since the calendar's views scroll
 * inside themselves. When another scroller takes over, its moves are measured from where it is.
 *
 * NOTE: scroll events don't bubble, so they're heard from the document on the way down (capture). A scroller with
 * nothing to scroll up and down, a row of chips swiped sideways, is left out, or its position of 0 would read as the
 * screen's top. Outside the app's shell (a display, the gallery) there's no frame, and nothing slides away.
 *
 * @param enabled - Whether anything slides away.
 * @returns Whether it should be away.
 * Side effects: listens to scrolling in the page while enabled.
 */
export function useScrollAway(enabled: boolean): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!enabled) return undefined;
    const frame = document.querySelector<HTMLElement>("[data-screen-frame]");
    if (frame === null) return undefined;
    let scroller: HTMLElement = frame;
    let state: ScrollAway = { away: false, anchor: scrolledTop(frame) };
    const onScroll = (event: Event) => {
      const { target } = event;
      if (!(target instanceof HTMLElement) || !frame.contains(target)) return;
      if (target.scrollHeight <= target.clientHeight) return;
      const top = scrolledTop(target);
      if (target !== scroller) {
        scroller = target;
        state = { away: state.away, anchor: top };
      }
      state = nextScrollAway(state, top);
      setAway(state.away);
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [enabled]);
  return enabled && away;
}
