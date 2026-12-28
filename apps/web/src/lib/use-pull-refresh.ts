// use-pull-refresh.ts: pulling down to refresh, on touch events over the app's screen frame: the pull's travel as the
// finger moves, and the refresh once it's released past the threshold.
"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { takesTyping } from "./pinned-page";
import {
  claimPull,
  isArmed,
  mayStartPull,
  PULL_THRESHOLD_PX,
  resistedDistance,
  NO_OVERSCROLL,
  scrolledAbove,
  stepOverscroll,
  type Overscroll,
  type PullBox,
  type PullPhase,
} from "./pull-refresh";
import { coveredByModal } from "./screen-cover";

/** Where a pull is: none, following the finger, or refreshing after a release past the threshold. */
export interface PullState {
  readonly phase: PullPhase;
  /** The pull's travel in CSS pixels: 0 while idle, the threshold while refreshing. */
  readonly distance: number;
  /** The pull is iOS's own rubber band, which moves the content itself (`stepOverscroll`, #1789). */
  readonly rubberBand: boolean;
}

const IDLE: PullState = { phase: "idle", distance: 0, rubberBand: false };

/**
 * The scrollers a touch is inside, from its target up to the screen's frame, as `scrolledAbove` reads them; only those
 * holding more than they show.
 *
 * @param target - The element touched.
 * @param frame - The screen's frame.
 * @returns The boxes, the nearest first.
 */
function pullBoxes(target: Element, frame: Element): PullBox[] {
  const boxes: PullBox[] = [];
  for (let node: Element | null = target; node !== null; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight) {
      boxes.push({
        overflowY: getComputedStyle(node).overflowY,
        scrollTop: node.scrollTop,
        scrollHeight: node.scrollHeight,
        clientHeight: node.clientHeight,
      });
    }
    if (node === frame) break;
  }
  return boxes;
}

/**
 * Pull down to refresh over a scrolling frame (the app's screens, on a phone). A touch at the top of everything under
 * it, with nothing over the screen and no field taking typing, becomes a pull when its first move goes down; its travel
 * then follows the finger on the resistance curve (the content moving down by it, `contentOffset`), a release past the
 * threshold calls `onRefresh` and holds the pull refreshing until it settles, and a release short of it lets it go back.
 *
 * NOTE: the move listener is added for a touch that may become a pull, and only it is not passive, so the screen's
 * ordinary scrolling never waits on script. It cancels the moves of a claimed pull, so the browser neither scrolls nor
 * bounces the frame while the content follows the finger itself (#1786); the shell's overscroll is off already (#1172),
 * so nothing else would take them.
 *
 * A touch that began below the top, or moved up first, scrolls as the browser's, and WebKit can't have it claimed later
 * (#1589). It's followed with passive listeners instead: while the finger is down, iOS's rubber band past the top is
 * the pull's travel, and a lift past the threshold refreshes (`stepOverscroll`, #1789). Android has no rubber band, its
 * `scrollTop` stopping at 0, so there such a drag stays a scroll: only a touch begun at the top pulls.
 *
 * Side effects: touch listeners on the frame while enabled; `onRefresh` once per release past the threshold.
 *
 * @param frameRef - The scrolling frame the screens draw in.
 * @param options - Whether the pull is on, and the refresh.
 * @param options.enabled - On a phone in the app; off, no listener is added.
 * @param options.onRefresh - The refresh, whose promise the indicator spins for.
 * @returns The pull's phase and travel.
 */
export function usePullToRefresh(
  frameRef: RefObject<HTMLElement | null>,
  options: { readonly enabled: boolean; readonly onRefresh: () => Promise<void> },
): PullState {
  const [state, setState] = useState<PullState>(IDLE);
  const onRefreshRef = useRef(options.onRefresh);
  useEffect(() => {
    onRefreshRef.current = options.onRefresh;
  });
  const { enabled } = options;
  useEffect(() => {
    const frame = frameRef.current;
    if (!enabled || frame === null) return undefined;
    // NOTE: the function declarations below are hoisted, so they lose the null check above; this keeps it for them.
    const scroller: HTMLElement = frame;
    let refreshing = false;
    // The touch being followed: where it began, whether its first move made it a pull, and the travel so far.
    let gesture: { x: number; y: number; claimed: boolean; distance: number } | null = null;

    const finish = () => {
      frame.removeEventListener("touchmove", move);
      frame.removeEventListener("touchend", end);
      frame.removeEventListener("touchcancel", cancel);
      gesture = null;
    };
    function move(event: TouchEvent) {
      const touch = event.touches.length === 1 ? event.touches[0] : undefined;
      if (gesture === null || touch === undefined) {
        // A second finger: a pinch, never a pull.
        if (gesture?.claimed === true) setState(IDLE);
        finish();
        return;
      }
      const dx = touch.clientX - gesture.x;
      const dy = touch.clientY - gesture.y;
      if (!gesture.claimed) {
        const claim = claimPull(dx, dy);
        if (claim === "wait") return;
        if (claim === "release") {
          // A move up scrolls; if the drag comes back past the top, it rides the rubber band.
          finish();
          followOverscroll();
          return;
        }
        gesture.claimed = true;
      }
      if (event.cancelable) event.preventDefault();
      gesture.distance = resistedDistance(dy);
      setState({ phase: "pulling", distance: gesture.distance, rubberBand: false });
    }
    const refresh = () => {
      refreshing = true;
      setState({ phase: "refreshing", distance: PULL_THRESHOLD_PX, rubberBand: false });
      void onRefreshRef.current().finally(() => {
        refreshing = false;
        setState(IDLE);
      });
    };
    function end() {
      const pulled = gesture?.claimed === true && isArmed(gesture.distance);
      const claimed = gesture?.claimed === true;
      finish();
      if (!claimed) return;
      if (!pulled) {
        setState(IDLE);
        return;
      }
      refresh();
    }
    function cancel() {
      if (gesture?.claimed === true) setState(IDLE);
      finish();
    }

    // A drag the browser scrolls, followed in case it rides the rubber band past the top (#1789).
    let ride: Overscroll | null = null;
    const stopRiding = () => {
      frame.removeEventListener("scroll", rideScroll);
      frame.removeEventListener("touchmove", rideMove);
      frame.removeEventListener("touchend", rideEnd);
      frame.removeEventListener("touchcancel", rideCancel);
      ride = null;
    };
    const settle = (release: "refresh" | "back" | null) => {
      if (release === "refresh") refresh();
      else if (release === "back") setState(IDLE);
    };
    function rideScroll() {
      if (ride === null) return;
      const next = stepOverscroll(ride, { type: "scroll", scrollTop: scroller.scrollTop }).state;
      if (next.travel !== ride.travel) {
        setState(
          next.travel > 0 ? { phase: "pulling", distance: next.travel, rubberBand: true } : IDLE,
        );
      }
      ride = next;
    }
    function rideMove(event: TouchEvent) {
      if (event.touches.length > 1) {
        rideCancel();
        return;
      }
      // Read on the finger's moves as well as on scroll events, whichever WebKit sends during a bounce.
      rideScroll();
    }
    function rideEnd() {
      if (ride === null) return;
      const { release } = stepOverscroll(ride, { type: "lift", scrollTop: scroller.scrollTop });
      stopRiding();
      settle(release);
    }
    function rideCancel() {
      if (ride === null) return;
      const { release } = stepOverscroll(ride, { type: "cancel" });
      stopRiding();
      settle(release);
    }
    const followOverscroll = () => {
      ride = stepOverscroll(NO_OVERSCROLL, { type: "down" }).state;
      frame.addEventListener("scroll", rideScroll, { passive: true });
      frame.addEventListener("touchmove", rideMove, { passive: true });
      frame.addEventListener("touchend", rideEnd);
      frame.addEventListener("touchcancel", rideCancel);
    };
    const start = (event: TouchEvent) => {
      const touch = event.touches[0];
      const { target } = event;
      if (gesture !== null) finish();
      if (ride !== null) stopRiding();
      if (touch === undefined || !(target instanceof Element)) return;
      // A touch in a part that drags things itself, such as Home's layout editor, is never a pull (#1824).
      if (target.closest("[data-no-pull]") !== null) return;
      const page = {
        enabled: true,
        touches: event.touches.length,
        typing: takesTyping(document.activeElement),
        behindModal: coveredByModal(),
        refreshing,
      };
      const may = mayStartPull({ ...page, scrolled: scrolledAbove(pullBoxes(target, frame)) });
      if (!may) {
        // Scrolled down: the browser scrolls it, and it pulls only if it rides the rubber band past the top.
        if (mayStartPull({ ...page, scrolled: false })) followOverscroll();
        return;
      }
      gesture = { x: touch.clientX, y: touch.clientY, claimed: false, distance: 0 };
      // Not passive, so a claimed pull's moves can be cancelled before the browser acts on them.
      frame.addEventListener("touchmove", move, { passive: false });
      frame.addEventListener("touchend", end);
      frame.addEventListener("touchcancel", cancel);
    };
    frame.addEventListener("touchstart", start, { passive: true });
    return () => {
      frame.removeEventListener("touchstart", start);
      finish();
      stopRiding();
      setState(IDLE);
    };
  }, [frameRef, enabled]);
  return state;
}
