// store-choice.ts: the store each grocery list is shown for on this device, kept in the browser's storage, so a
// phone in a shop or a display by the door stays in that shop's order; without storage, until the page closes.

"use client";

import { useMemo, useSyncExternalStore } from "react";
import * as z from "zod";

/** The storage key: one JSON object of list ids to store ids. */
export const STORE_CHOICES_KEY = "lantern.list-stores";

const choicesSchema = z.record(z.uuid(), z.uuid());

/** The choices as last written, for when storage throws. */
let unsaved: string | null = null;
const listeners = new Set<() => void>();

/**
 * Reads the stored choices.
 *
 * @returns The JSON as stored, or null for none: a string, so `useSyncExternalStore` sees no change between reads.
 */
function readStored(): string | null {
  try {
    return window.localStorage.getItem(STORE_CHOICES_KEY);
  } catch {
    return unsaved;
  }
}

/**
 * Reads stored choices.
 *
 * @param stored - The stored JSON, or null.
 * @returns List ids to the stores they're shown for; anything unreadable counts as no choice.
 */
export function parseStoreChoices(stored: string | null): ReadonlyMap<string, string> {
  if (stored === null) return new Map();
  try {
    const parsed = choicesSchema.safeParse(JSON.parse(stored));
    return new Map(parsed.success ? Object.entries(parsed.data) : []);
  } catch {
    return new Map();
  }
}

/**
 * Shows a list for a store on this device, or for none, and tells the screens showing it.
 *
 * @param listId - The list.
 * @param storeId - The store, or null for none: every item, in the default order.
 *
 * Side effects: writes localStorage.
 */
export function chooseStore(listId: string, storeId: string | null): void {
  const choices = new Map(parseStoreChoices(readStored()));
  if (storeId === null) choices.delete(listId);
  else choices.set(listId, storeId);
  unsaved = JSON.stringify(Object.fromEntries(choices));
  try {
    window.localStorage.setItem(STORE_CHOICES_KEY, unsaved);
  } catch {
    // Without storage the choice holds while the page is open.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The stores this device shows its lists for. The server renders none, and the client reads them after hydration.
 *
 * @returns List ids to store ids; a store since deleted is the screen's to ignore.
 */
export function useStoreChoices(): ReadonlyMap<string, string> {
  const stored = useSyncExternalStore(subscribe, readStored, () => null);
  return useMemo(() => parseStoreChoices(stored), [stored]);
}
