// demo-tries.ts: the browser demo's Things to try: four things a visitor can do, each ticked when its write succeeds
// during this visit, in place of the first steps a real household's server answers.

import type { MutationCache, MutationKey, QueryClient } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import {
  CalendarPlusIcon,
  ClipboardCheckIcon,
  ShoppingBasketIcon,
  UtensilsIcon,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { addPath } from "@/lib/add-request";
import { CHORE_WRITES } from "@/lib/offline-writes-chores";
import { EVENT_WRITES } from "@/lib/offline-writes-events";
import { LIST_WRITES } from "@/lib/offline-writes-lists";
import { MEAL_WRITES } from "@/lib/offline-writes-meals";
import { appPath } from "../router";

/** One thing to try: what it opens and the queued write whose success ticks it. */
export interface DemoTry {
  readonly id: "try-chore" | "try-grocery" | "try-meal" | "try-event";
  readonly icon: LucideIcon;
  readonly href: string;
  readonly write: MutationKey;
}

/**
 * The things to try, in order. None leads to anything the demo leaves out, and the words name no seed facts that could
 * go stale; the milk line follows `categorize`'s starter map, which files milk under Dairy and eggs.
 */
export const DEMO_TRIES: readonly DemoTry[] = [
  {
    id: "try-chore",
    icon: ClipboardCheckIcon,
    href: appPath("chores"),
    write: CHORE_WRITES.complete,
  },
  {
    id: "try-grocery",
    icon: ShoppingBasketIcon,
    href: addPath(appPath("lists")),
    write: LIST_WRITES.createItem,
  },
  {
    id: "try-meal",
    icon: UtensilsIcon,
    href: addPath(appPath("meals")),
    write: MEAL_WRITES.createEntry,
  },
  {
    id: "try-event",
    icon: CalendarPlusIcon,
    href: addPath(appPath("calendar")),
    write: EVENT_WRITES.createEvent,
  },
];

/**
 * The try a write ticks.
 *
 * @param key - The mutation's key.
 * @returns The try's id, or null for any other write.
 */
export function tryForWrite(key: MutationKey | undefined): DemoTry["id"] | null {
  if (key === undefined) return null;
  const wanted = JSON.stringify(key);
  return DEMO_TRIES.find((entry) => JSON.stringify(entry.write) === wanted)?.id ?? null;
}

// The tries done this visit. In memory only: Start over reloads into a fresh household, and the ticks go with it.
let tried: ReadonlySet<DemoTry["id"]> = new Set();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): ReadonlySet<DemoTry["id"]> {
  return tried;
}

/**
 * The tries done this visit, read once, outside React's rendering.
 *
 * @returns Their ids.
 */
export function triedNow(): ReadonlySet<DemoTry["id"]> {
  return tried;
}

/**
 * Ticks the tries whose writes succeed in a mutation cache.
 *
 * Side effects: subscribes to the cache until the returned function is called; updates the tries done.
 *
 * @param cache - The query client's mutation cache.
 * @param onTried - Called once with each try newly done.
 * @returns Unsubscribes.
 */
export function watchDemoTries(
  cache: MutationCache,
  onTried: (id: DemoTry["id"]) => void,
): () => void {
  return cache.subscribe((event) => {
    if (event.type !== "updated" || event.mutation.state.status !== "success") return;
    const id = tryForWrite(event.mutation.options.mutationKey);
    if (id === null || tried.has(id)) return;
    tried = new Set([...tried, id]);
    for (const listener of listeners) listener();
    onTried(id);
  });
}

/**
 * Watches this visit's writes for the tries, while in the demo: mounted once, by the welcome's controller, so a try
 * done on any screen counts.
 *
 * @param enabled - Whether the app is the demo.
 * @param onTried - Called once with each try newly done, such as to toast it.
 */
export function useDemoTryWatch(enabled: boolean, onTried: (id: DemoTry["id"]) => void): void {
  const client: QueryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return undefined;
    return watchDemoTries(client.getMutationCache(), onTried);
  }, [client, enabled, onTried]);
}

/**
 * The tries done this visit.
 *
 * @returns Their ids.
 */
export function useDemoTries(): ReadonlySet<DemoTry["id"]> {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Forgets the tries done; for tests. */
export function resetDemoTries(): void {
  tried = new Set();
}
