// device-arrangement.ts: this device's own layouts of Home's cards, one per member who made one, which Customise keeps
// for This device and Home shows before the member's own (docs/decisions/1677-device-home.md).
"use client";

import {
  DASHBOARD_SCALE,
  layoutCards,
  storedArrangementSchema,
  storedScaleSchema,
  type DashboardEntry,
  type PlacedEntry,
} from "@app/shared";
import { useMemo, useSyncExternalStore } from "react";

/**
 * Where the app keeps them: JSON, each member's id to their layout, as `{ cards, scale }` since the grid (#1798), or
 * the list of cards an earlier version kept, read at 100%. Nothing kept means none on this device.
 */
export const DEVICE_ARRANGEMENT_KEY = "lantern.home-cards";

/** A member's layout on this device: every card, placed, and the scale. */
export interface DeviceLayout {
  readonly cards: PlacedEntry[];
  readonly scale: number;
}

const listeners = new Set<() => void>();

/**
 * The text when storage refused it, as some private windows do, which lasts until the page is left; undefined while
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
    return localStorage.getItem(DEVICE_ARRANGEMENT_KEY);
  } catch {
    return null;
  }
}

/**
 * Reads kept text as its arrangements by member, leaving each one as stored.
 *
 * @param kept - What was kept under {@link DEVICE_ARRANGEMENT_KEY}, or null.
 * @returns Each member's id to what's kept for them; empty for nothing kept or text that isn't such a record.
 */
function keptRecord(kept: string | null): Record<string, unknown> {
  if (kept === null) return {};
  try {
    const parsed: unknown = JSON.parse(kept);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Reads one member's layout on this device from the kept text: `{ cards, scale }`, or a list of cards as an earlier
 * version kept it, at 100%.
 *
 * @param kept - What was kept under {@link DEVICE_ARRANGEMENT_KEY}, or null.
 * @param memberId - The signed-in member.
 * @returns Their layout, complete and placed (`layoutCards`), with its scale, or null for none: nothing kept for them,
 *   or text another version or a damaged store left.
 */
export function deviceLayoutFrom(kept: string | null, memberId: string): DeviceLayout | null {
  const record = keptRecord(kept);
  if (!Object.hasOwn(record, memberId)) return null;
  const value = record[memberId];
  const wrapped = typeof value === "object" && value !== null && !Array.isArray(value);
  const own = storedArrangementSchema.parse(wrapped ? (value as { cards?: unknown }).cards : value);
  if (own === undefined) return null;
  return {
    cards: layoutCards(own),
    scale: wrapped
      ? storedScaleSchema.parse((value as { scale?: unknown }).scale)
      : DASHBOARD_SCALE.initial,
  };
}

/**
 * Reads one member's cards on this device from the kept text.
 *
 * @param kept - What was kept under {@link DEVICE_ARRANGEMENT_KEY}, or null.
 * @param memberId - The signed-in member.
 * @returns Their cards, complete and placed, or null for none (`deviceLayoutFrom`).
 */
export function deviceArrangementFrom(kept: string | null, memberId: string): PlacedEntry[] | null {
  return deviceLayoutFrom(kept, memberId)?.cards ?? null;
}

/**
 * The kept text with one member's layout put in or taken out, the others' kept as they are.
 *
 * @param kept - What was kept under {@link DEVICE_ARRANGEMENT_KEY}, or null.
 * @param memberId - The signed-in member.
 * @param entries - Their cards for this device, or null to drop the layout.
 * @param scale - Its scale; left out, the one kept for them, or 100%.
 * @returns The text to keep, or null for nothing, once no member has one.
 */
export function keptWith(
  kept: string | null,
  memberId: string,
  entries: readonly DashboardEntry[] | null,
  scale?: number,
): string | null {
  const others = Object.entries(keptRecord(kept)).filter(([id]) => id !== memberId);
  const layout = {
    cards: entries,
    scale: scale ?? deviceLayoutFrom(kept, memberId)?.scale ?? DASHBOARD_SCALE.initial,
  };
  const next = Object.fromEntries(entries === null ? others : [...others, [memberId, layout]]);
  return Object.keys(next).length === 0 ? null : JSON.stringify(next);
}

/**
 * Keeps a member's layout for this device, or drops it so the device shows theirs from the server again; Home follows
 * at once.
 *
 * @param memberId - The signed-in member.
 * @param entries - The whole layout, or null to drop it.
 * @param scale - Its scale; left out, the one kept, or 100%.
 * Side effects: writes or removes the localStorage key, and tells everything reading it.
 */
export function setDeviceArrangement(
  memberId: string,
  entries: readonly DashboardEntry[] | null,
  scale?: number,
): void {
  const text = keptWith(readKept(), memberId, entries, scale);
  try {
    if (text === null) localStorage.removeItem(DEVICE_ARRANGEMENT_KEY);
    else localStorage.setItem(DEVICE_ARRANGEMENT_KEY, text);
    unstored = undefined;
  } catch {
    unstored = text;
  }
  for (const listener of listeners) listener();
}

/**
 * Follows the kept arrangements, here and from another tab (the storage event).
 *
 * @param onChange - Called when they may have changed.
 * @returns The unsubscribe.
 */
function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key === DEVICE_ARRANGEMENT_KEY || event.key === null) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * A member's arrangement on this device, kept current.
 *
 * @param memberId - The signed-in member, or undefined where there's none to keep one for (a display, or a login
 *   without a member).
 * @returns Their cards, complete and placed, or null for none; none while rendered on the server.
 */
export function useDeviceArrangement(memberId: string | undefined): PlacedEntry[] | null {
  return useDeviceLayout(memberId)?.cards ?? null;
}

/**
 * A member's layout on this device with its scale, kept current.
 *
 * @param memberId - The signed-in member, or undefined where there's none to keep one for (a display, or a login
 *   without a member).
 * @returns Their layout, complete and placed, with its scale, or null for none; none while rendered on the server.
 */
export function useDeviceLayout(memberId: string | undefined): DeviceLayout | null {
  // The text is the snapshot, a string that compares by value, so a render doesn't make a new layout for React to see.
  const kept = useSyncExternalStore(subscribe, readKept, () => null);
  return useMemo(
    () => (memberId === undefined ? null : deviceLayoutFrom(kept, memberId)),
    [kept, memberId],
  );
}
