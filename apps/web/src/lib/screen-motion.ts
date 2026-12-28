// screen-motion.ts: the phone app's screen transitions: a push slides the next screen in from the right over the last,
// a pop slides it back, and a tab switch crossfades, through the View Transitions API where the browser has it.

// The direction is nav-direction.ts's; the keyframes are `screen-push-*` and `screen-pop-*` in globals.css, which read
// `data-screen-motion` on <html> while a transition runs (docs/decisions/1625-phone-transitions.md). Where a transition
// doesn't apply, the screen opens as it always has, with the shell's `screen-enter` fade.
"use client";

import { useEffect, useLayoutEffect } from "react";
import { navDirection, popDirection, type NavDirection, type NavMove } from "./nav-direction";
import { takesTyping } from "./pinned-page";

/** Phone widths, under md, where the app's screens slide; the desktop keeps its fade. */
const PHONE = "(max-width: 47.99rem)";

/** The longest a transition waits for the next screen to render before showing whatever is there. */
const RENDER_WAIT_MS = 400;

/** How many of the app's moves are kept for going back through the history. */
const KEPT_MOVES = 50;

/** The path the shell shows, as its last layout effect reported it; null while the app's shell isn't mounted. */
let shown: string | null = null;

/** The transition waiting for a path to render, and how to let it go on. */
let waiting: { readonly path: string; readonly resolve: () => void } | null = null;

/** The app's moves, oldest first, for {@link popDirection}. */
let moves: readonly NavMove[] = [];

/** The running transition's mark, so an older one finishing late doesn't clear a newer one's. */
let running = 0;

/** True while a held-back popstate is dispatched again, so the listener lets it through. */
let replaying = false;

/**
 * Whether a move may be drawn as a transition here and now.
 *
 * @param direction - Which way it goes.
 * @returns False without the API, on the desktop, under reduced motion, where the device turned transitions off,
 *   before the shell has rendered, and while a field takes typing: the keyboard going away would resize the page
 *   under the transition, which the browser then skips anyway.
 */
function mayTransition(direction: NavDirection): boolean {
  if (direction === "none" || shown === null) return false;
  if (typeof document.startViewTransition !== "function") return false;
  if (!window.matchMedia(PHONE).matches) return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  if (document.documentElement.dataset.screenTransitions === "off") return false;
  return !takesTyping(document.activeElement);
}

/**
 * Resolves once the shell has rendered a path, or after {@link RENDER_WAIT_MS} at the most.
 *
 * NOTE: Next.js renders a history change inside a React transition of its own, so the next screen isn't in the DOM
 * when `pushState` returns, which kept the API out before (docs/decisions/1182-screen-transitions.md). The browser
 * keeps showing the last frame while the transition's update is pending, so the update waits for the shell's layout
 * effect, which runs after React commits and before the browser paints. The limit keeps a screen that never renders
 * that path (a redirect, a closed screen) from freezing the page.
 *
 * @param path - The path, without a query.
 * @returns The wait.
 */
function rendered(path: string): Promise<void> {
  if (shown === path) return Promise.resolve();
  waiting?.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, RENDER_WAIT_MS);
    waiting = {
      path,
      resolve: () => {
        clearTimeout(timer);
        resolve();
      },
    };
  });
}

/**
 * Whether a phone's screen transition is running now: a screen that mounts meanwhile arrives by the slide or the
 * crossfade, so it doesn't fade in as well.
 *
 * @returns True while `data-screen-motion` is on <html>.
 */
export function screenMotionRunning(): boolean {
  return (
    typeof document !== "undefined" && document.documentElement.dataset.screenMotion !== undefined
  );
}

/**
 * Runs a move inside a view transition, marked with its direction for the stylesheet.
 *
 * @param direction - Push, pop, or fade.
 * @param to - The path the move ends on, without a query.
 * @param update - Changes the history; the browser draws the last frame until it and the render are done.
 * Side effects: sets and later clears `data-screen-motion` on <html>; starts a view transition.
 */
function transition(direction: NavDirection, to: string, update: () => void): void {
  const root = document.documentElement;
  running += 1;
  const mark = running;
  root.dataset.screenMotion = direction;
  const done = () => {
    if (running === mark) delete root.dataset.screenMotion;
  };
  const view = document.startViewTransition(async () => {
    update();
    await rendered(to);
  });
  // A skipped transition rejects these; the update has run all the same.
  view.finished.then(done, done);
  view.ready.catch(() => undefined);
}

/**
 * A path's own part, without the query.
 *
 * @param path - A path from the app, maybe with a query.
 * @returns The path name.
 */
function pathOf(path: string): string {
  return new URL(path, window.location.href).pathname;
}

/**
 * Pushes a history entry, drawn as a transition on a phone: by the paths, or a crossfade for a tab switch.
 *
 * @param path - Where to go, maybe with a query.
 * @param push - Pushes the entry.
 * @param motion - `fade` for a tab switch (the bottom bar), `plain` for no transition (the sidebar's sheet, which is
 *   closing over the screen), or the paths' own direction by default.
 * Side effects: calls `push`, inside a view transition where one applies; remembers the move for the history.
 */
export function pushWithMotion(path: string, push: () => void, motion?: "fade" | "plain"): void {
  const from = window.location.pathname;
  const to = pathOf(path);
  const byPaths = navDirection(from, to);
  // A tab switch, from the bar or the sheet, is a crossfade whichever way the paths go, and so is Back from it.
  const kept = byPaths === "none" || motion === undefined ? byPaths : "fade";
  if (kept !== "none") moves = [...moves.slice(1 - KEPT_MOVES), { from, to, direction: kept }];
  const direction = motion === "plain" ? "none" : kept;
  if (mayTransition(direction)) transition(direction, to, push);
  else push();
}

/**
 * Tells waiting transitions which path the shell has rendered. The shell calls it on every path.
 *
 * @param path - The path shown, without a query.
 * Side effects: lets a transition waiting for it go on.
 */
export function useScreenShown(path: string): void {
  useLayoutEffect(() => {
    shown = path;
    if (waiting?.path === path) {
      waiting.resolve();
      waiting = null;
    }
  }, [path]);
  useEffect(
    () => () => {
      shown = null;
    },
    [],
  );
}

/**
 * Draws the browser's Back and Forward as transitions too, while the app's shell is mounted.
 *
 * NOTE: by the time `popstate` fires the address has changed, and Next.js's own listener renders the next screen in
 * a task of its own, which could land before the browser captures the last frame, so the transition would slide the
 * new screen over itself. So this listener, on the capture phase (which runs before Next.js's at the window), holds
 * the event back and dispatches it again inside the transition's update. Next.js reads only `event.state` and the
 * address, both still as they were. Anything that isn't a phone transition passes untouched.
 *
 * Side effects: listens for `popstate` on the window, stopping and dispatching again the events it draws.
 */
export function usePopMotion(): void {
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      if (replaying || shown === null) return;
      const to = window.location.pathname;
      const direction = popDirection(moves, shown, to);
      if (!mayTransition(direction)) return;
      event.stopImmediatePropagation();
      transition(direction, to, () => {
        replaying = true;
        try {
          window.dispatchEvent(new PopStateEvent("popstate", { state: event.state as unknown }));
        } finally {
          replaying = false;
        }
      });
    };
    window.addEventListener("popstate", onPop, { capture: true });
    return () => {
      window.removeEventListener("popstate", onPop, { capture: true });
    };
  }, []);
}
