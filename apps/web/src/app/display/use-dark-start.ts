// use-dark-start.ts: the reloaded display's dark start (#1645): whether it holds, and lifting it as the screensaver
// comes back, can't, or someone touches the screen.
"use client";

import { useEffect, useSyncExternalStore } from "react";
import { darkStartStep, liftDarkStart, type DarkStartState } from "@/lib/reload-dark";

/**
 * Follows `data-reload-dark` on `<html>`, which the inline script sets and anything may lift.
 *
 * @param changed - Called when the attribute changes.
 * @returns The unsubscribe.
 */
function subscribe(changed: () => void): () => void {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributeFilter: ["data-reload-dark"] });
  return () => {
    observer.disconnect();
  };
}

/**
 * Whether the dark start holds.
 *
 * @returns True while `<html data-reload-dark="on">`.
 */
function darkNow(): boolean {
  return document.documentElement.dataset.reloadDark === "on";
}

/**
 * The server never starts dark: the inline script decides in the browser, before hydration.
 *
 * @returns False.
 */
function darkOnServer(): boolean {
  return false;
}

/**
 * Whether a display that reloaded during its screensaver still starts dark. A touch takes the dark start away at once,
 * as it lifts night mode's cover; {@link useLiftDarkStart} lifts it as the screensaver comes back or can't, and the
 * inline script lifts it by itself if it holds too long.
 *
 * @returns Whether the dark start holds, for `useScreensaver`'s `resume`.
 *
 * Side effects: an attribute observer on `<html>`; while it holds, input listeners on the window that remove
 * `data-reload-dark`.
 */
export function useDarkStart(): boolean {
  const dark = useSyncExternalStore(subscribe, darkNow, darkOnServer);
  useEffect(() => {
    if (!dark) return undefined;
    const touched = () => {
      liftDarkStart(document.documentElement, "cut");
    };
    const events = ["pointerdown", "keydown"] as const;
    for (const name of events) window.addEventListener(name, touched, { capture: true });
    return () => {
      for (const name of events) window.removeEventListener(name, touched, { capture: true });
    };
  }, [dark]);
  return dark;
}

/**
 * Lifts the dark start as `darkStartStep` says: at once beneath the screensaver once it shows (black until its first
 * photo fades in), or fading when it can't start; it holds while the photos are on the way.
 *
 * @param dark - Whether the dark start holds, from {@link useDarkStart}.
 * @param state - Whether the screensaver shows and whether it still can start.
 *
 * Side effects: changes or removes `data-reload-dark` on `<html>`.
 */
export function useLiftDarkStart(dark: boolean, state: DarkStartState): void {
  const step = dark ? darkStartStep(state) : "hold";
  useEffect(() => {
    if (step !== "hold") liftDarkStart(document.documentElement, step);
  }, [step]);
}
