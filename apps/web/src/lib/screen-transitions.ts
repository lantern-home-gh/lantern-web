// screen-transitions.ts: the short fade each screen opens with, in the app and on displays, and the switch that turns
// it off: a device's own choice in the app (More → Appearance), kept in this browser.

// The fade itself is CSS (`screen-enter` in globals.css), on a wrapper the shells key by the path, so every change of
// path mounts it again. Off is `data-screen-transitions="off"` on <html>; a display sets it from its own settings.
"use client";

import { useSyncExternalStore } from "react";

/** Where the app keeps this device's choice; nothing stored means on. */
export const SCREEN_TRANSITIONS_KEY = "lantern.screen-transitions";

/** The class that fades a screen in as it mounts (globals.css). */
export const SCREEN_ENTER_CLASS = "screen-enter";

const listeners = new Set<() => void>();

/** A record's id in a path: a UUID, as every id Lantern makes is. */
const ID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether a path segment picks an item within its screen: a record's id, or `new` for one being made (on Lists and
 * To-dos, a dialog over the board).
 *
 * @param segment - One segment of a path.
 * @returns Whether it names an item rather than a page.
 */
function picksItem(segment: string): boolean {
  return segment === "new" || ID_SEGMENT.test(segment);
}

/**
 * Which screen a path shows, for the shells to key the fade's wrapper and the app's scroll by: the path up to its
 * first item. A named page (Settings → Inbox, Chores' History, Meals' templates) is a screen of its own and fades in;
 * an id, or `new`, picks an item within its screen (a countdown, one list of the board, a recipe, the new-list dialog),
 * which stays mounted, so the page behind a dialog neither fades nor loses its place.
 *
 * @param path - The page's path, such as `/app/countdowns/0190…`.
 * @returns The screen's part of it, such as `/app/countdowns`.
 */
export function screenKey(path: string): string {
  const segments = path.split("/");
  const item = segments.findIndex(picksItem);
  return item === -1 ? path : segments.slice(0, item).join("/");
}

/**
 * Whether a stored choice leaves the fade on.
 *
 * @param stored - What localStorage holds under {@link SCREEN_TRANSITIONS_KEY}, or `null`.
 * @returns `false` only for `"off"`: nothing stored, or anything else, is on.
 */
export function screenTransitionsFrom(stored: string | null): boolean {
  return stored !== "off";
}

/**
 * This device's choice.
 *
 * @returns Whether screens fade in; on where storage can't be read.
 */
export function readScreenTransitions(): boolean {
  try {
    return screenTransitionsFrom(localStorage.getItem(SCREEN_TRANSITIONS_KEY));
  } catch {
    return true;
  }
}

/**
 * Puts the choice on `<html>`, where the stylesheet reads it.
 *
 * @param on - Whether screens fade in.
 * Side effects: sets or removes `data-screen-transitions` on the document's root.
 */
export function applyScreenTransitions(on: boolean): void {
  const root = document.documentElement;
  if (on) delete root.dataset.screenTransitions;
  else root.dataset.screenTransitions = "off";
}

/**
 * Keeps this device's choice and applies it at once.
 *
 * @param on - Whether screens fade in.
 * Side effects: writes localStorage (removing the key for on), sets `<html>`'s attribute, and tells the switches.
 */
export function setScreenTransitions(on: boolean): void {
  try {
    if (on) localStorage.removeItem(SCREEN_TRANSITIONS_KEY);
    else localStorage.setItem(SCREEN_TRANSITIONS_KEY, "off");
  } catch {
    // Without storage the choice lasts until the page is left, which is all such a browser keeps.
  }
  applyScreenTransitions(on);
  for (const listener of listeners) listener();
}

/**
 * Follows the choice, here and from another tab (the storage event).
 *
 * @param onChange - Called when the choice may have changed.
 * @returns The unsubscribe.
 */
function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key === SCREEN_TRANSITIONS_KEY || event.key === null) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * This device's choice, kept current.
 *
 * @returns Whether screens fade in; on while rendered on the server.
 */
export function useScreenTransitions(): boolean {
  return useSyncExternalStore(subscribe, readScreenTransitions, () => true);
}
