// bottom-bar-choice.ts: this device's choice of the phone's bottom bar tabs, which More → Bottom bar sets and the bar
// follows at once, kept in this browser (docs/decisions/1655-choose-bar-tabs.md).
"use client";

import { useMemo, useSyncExternalStore } from "react";
import { DEFAULT_CHOICE, readBarChoice, type BarChoice } from "./bottom-bar-items";

/** Where the app keeps the choice: its four screens as JSON. Nothing stored means the default. */
export const BAR_CHOICE_KEY = "lantern.bottom-bar";

const listeners = new Set<() => void>();

/**
 * The choice when storage refused it, as some private windows do, which lasts until the page is left; undefined while
 * storage holds it.
 */
let unstored: string | null | undefined;

/**
 * What's kept, as text.
 *
 * @returns The stored text, or the one storage refused; null for none.
 */
function readKept(): string | null {
  if (unstored !== undefined) return unstored;
  try {
    return localStorage.getItem(BAR_CHOICE_KEY);
  } catch {
    return null;
  }
}

/**
 * Reads kept text as a choice.
 *
 * @param kept - What was kept under {@link BAR_CHOICE_KEY}, or null.
 * @returns The four screens, or null for the default: nothing kept, or text that isn't a choice.
 */
export function barChoiceFrom(kept: string | null): readonly BarChoice[] | null {
  if (kept === null) return null;
  try {
    return readBarChoice(JSON.parse(kept));
  } catch {
    return null;
  }
}

/**
 * Keeps this device's choice; the bar and the page follow at once. The default is kept as nothing, so a later
 * version's default reaches a device that never chose.
 *
 * @param choice - The four screens, or null for the default.
 * Side effects: writes or removes the localStorage key, and tells everything reading the choice.
 */
export function setBarChoice(choice: readonly BarChoice[] | null): void {
  const usual = choice === null || choice.every((tab, place) => tab === DEFAULT_CHOICE[place]);
  const text = usual ? null : JSON.stringify(choice);
  try {
    if (text === null) localStorage.removeItem(BAR_CHOICE_KEY);
    else localStorage.setItem(BAR_CHOICE_KEY, text);
    unstored = undefined;
  } catch {
    unstored = text;
  }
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
    if (event.key === BAR_CHOICE_KEY || event.key === null) onChange();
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
 * @returns The four screens, or null for the default; the default while rendered on the server.
 */
export function useBarChoice(): readonly BarChoice[] | null {
  // The text is the snapshot, a string that compares by value, so a render doesn't make a new array for React to see.
  const kept = useSyncExternalStore(subscribe, readKept, () => null);
  return useMemo(() => barChoiceFrom(kept), [kept]);
}
