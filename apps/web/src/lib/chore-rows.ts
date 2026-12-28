// chore-rows.ts: a list of chores as Home's card and the Chores screen show them: the open ones, then the done ones. A
// chore done or undone stays where it was for a moment, then slides into its part of the list (#693, #2045).
"use client";

import { useEffect, useState, type RefCallback } from "react";
import type { ChoreOccurrenceShown } from "./offline-chores";
import { useLeaving, type RowMotion } from "./use-leaving";
import { useRowMoves } from "./use-row-moves";

/** A chore on screen: as it is now, and how it moves. */
export interface ChoreRow {
  readonly key: string;
  readonly occurrence: ChoreOccurrenceShown;
  readonly motion: RowMotion;
}

/** The part of a list a chore shows in: among the open ones, or the done ones. */
export type ChorePart = "open" | "done";

/**
 * How long a chore done or undone stays where it was before it moves to its part, in ms: as long as its check's burst
 * (`check-burst` in globals.css), so the stars fly from where it was pressed, and a second press meanwhile, putting it
 * back, leaves it where it is.
 */
export const SETTLE_MS = 600;

/**
 * Stands in the list where the done chores start, so a row's part is its side of it, a row leaving the list included.
 * No chore's key, which holds a slash, is this.
 */
const DONE_START = "done";

/** A place in the list: a chore, or where the done ones start. */
type Entry = ChoreOccurrenceShown | typeof DONE_START;

/** What a list remembers about its chores' parts. */
export interface ChoreParts {
  /** The chores' keys with the parts they belong in, as last seen, to tell when the list changes. */
  readonly seen: string;
  /** The part each chore belongs in, by key, as last seen. */
  readonly belongs: ReadonlyMap<string, ChorePart>;
  /** The part each chore shows in: where it belongs, or, for one that changed part on screen, where it was. */
  readonly shown: ReadonlyMap<string, ChorePart>;
}

/**
 * An occurrence's key in a list: its chore and its time.
 *
 * @param occurrence - The occurrence.
 * @returns The key.
 */
export function choreRowKey(occurrence: ChoreOccurrenceShown): string {
  return `${occurrence.choreId}/${occurrence.key}`;
}

/**
 * The part a chore belongs in now.
 *
 * @param occurrence - The occurrence.
 * @returns Open while it has no completion; done once done, waiting for approval, or skipped.
 */
export function partOf(occurrence: ChoreOccurrenceShown): ChorePart {
  return occurrence.completion === null ? "open" : "done";
}

/**
 * The parts the chores belong in.
 *
 * @param occurrences - The list's chores.
 * @returns Each chore's part, by key.
 */
function partsOf(occurrences: readonly ChoreOccurrenceShown[]): Map<string, ChorePart> {
  return new Map(occurrences.map((occurrence) => [choreRowKey(occurrence), partOf(occurrence)]));
}

/**
 * The list's chores and their parts as one string, which changes exactly when the list or a part does.
 *
 * @param belongs - Each chore's part, by key.
 * @returns The string.
 */
function seenOf(belongs: ReadonlyMap<string, ChorePart>): string {
  return Array.from(belongs, ([key, part]) => `${key} ${part}`).join("\n");
}

/**
 * The memory of a list first seen: every chore in its part.
 *
 * @param occurrences - The list's chores.
 * @returns The memory.
 */
export function rememberParts(occurrences: readonly ChoreOccurrenceShown[]): ChoreParts {
  const belongs = partsOf(occurrences);
  return { seen: seenOf(belongs), belongs, shown: belongs };
}

/**
 * The memory once the list has changed: a chore already on screen keeps showing in its part, wherever it belongs now,
 * until it settles ({@link settleParts}); a chore new to the list shows where it belongs; a chore gone is forgotten.
 *
 * @param memory - What the list remembered.
 * @param occurrences - The list's chores now.
 * @returns The new memory.
 */
export function nextParts(
  memory: ChoreParts,
  occurrences: readonly ChoreOccurrenceShown[],
): ChoreParts {
  const belongs = partsOf(occurrences);
  const shown = new Map(
    Array.from(belongs, ([key, part]): [string, ChorePart] => [key, memory.shown.get(key) ?? part]),
  );
  return { seen: seenOf(belongs), belongs, shown };
}

/**
 * The chores showing outside the part they belong in, waiting to settle.
 *
 * @param memory - What the list remembers.
 * @returns Their keys, in the list's order.
 */
export function unsettledKeys(memory: ChoreParts): string[] {
  return Array.from(memory.belongs)
    .filter(([key, part]) => memory.shown.get(key) !== part)
    .map(([key]) => key);
}

/**
 * The memory once chores have settled: each moves to the part it belongs in.
 *
 * @param memory - What the list remembers.
 * @param keys - The chores settling.
 * @returns The new memory.
 */
export function settleParts(memory: ChoreParts, keys: ReadonlySet<string>): ChoreParts {
  const shown = new Map(
    Array.from(memory.shown, ([key, part]): [string, ChorePart] => [
      key,
      keys.has(key) ? (memory.belongs.get(key) ?? part) : part,
    ]),
  );
  return { ...memory, shown };
}

/**
 * The list in the order it shows: the chores showing among the open ones, where the done ones start, then the chores
 * showing among the done ones, each part in the day read's order. An empty list has no start of the done ones, so its
 * first chores are taken as its data arriving (`useLeaving`).
 *
 * @param memory - What the list remembers, up to date with the chores.
 * @param occurrences - The list's chores, in the day read's order.
 * @returns The places.
 */
export function shownOrder(
  memory: ChoreParts,
  occurrences: readonly ChoreOccurrenceShown[],
): Entry[] {
  if (occurrences.length === 0) return [];
  const shown = (occurrence: ChoreOccurrenceShown) =>
    memory.shown.get(choreRowKey(occurrence)) ?? partOf(occurrence);
  return [
    ...occurrences.filter((occurrence) => shown(occurrence) === "open"),
    DONE_START,
    ...occurrences.filter((occurrence) => shown(occurrence) === "done"),
  ];
}

/**
 * A place's key in the list.
 *
 * @param entry - A chore, or where the done ones start.
 * @returns The key.
 */
function entryKey(entry: Entry): string {
  return entry === DONE_START ? DONE_START : choreRowKey(entry);
}

/**
 * The open and done chores of a list. A chore that changes part, done or undone here or elsewhere, stays where it was,
 * shown as it is now, for {@link SETTLE_MS}, then moves to its part, sliding there from where it was (`useRowMoves`):
 * it never leaves the list to come back. A chore that comes into the list or leaves it, such as anyone's chore going
 * under whoever did it, grows in or collapses out (`useLeaving`), a leaving one where it was.
 *
 * @param occurrences - The list's chores, in the day read's order.
 * @returns The open rows, the done rows, how many are open now, and the ref for the element holding every row, which
 *   each row's element marks with `moveRowProps` for its slide.
 *
 * Side effect: a timer while chores wait to settle.
 */
export function useChoreRows(occurrences: readonly ChoreOccurrenceShown[]): {
  readonly open: readonly ChoreRow[];
  readonly done: readonly ChoreRow[];
  readonly openCount: number;
  readonly listRef: RefCallback<HTMLElement>;
} {
  const [memory, setMemory] = useState(() => rememberParts(occurrences));
  let current = memory;
  // Adjusted while rendering, as useLeaving's memory is, so a chore is never committed in a part it then jumps from.
  if (seenOf(partsOf(occurrences)) !== memory.seen) {
    current = nextParts(memory, occurrences);
    setMemory(current);
  }
  const rows = useLeaving(shownOrder(current, occurrences), entryKey);
  const { ref, before } = useRowMoves(rows.map((row) => row.key).join("\n"));
  const unsettled = unsettledKeys(current).join("\n");
  useEffect(() => {
    if (unsettled === "") return undefined;
    const keys = new Set(unsettled.split("\n"));
    // NOTE: one timer for every chore waiting, as useLeaving has for its rows: a chore pressed while others wait
    // restarts it, so chores done one after another move together once the last has had its moment.
    const timer = setTimeout(() => {
      before();
      setMemory((remembered) => settleParts(remembered, keys));
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [unsettled, before]);
  const latest = new Map(occurrences.map((occurrence) => [choreRowKey(occurrence), occurrence]));
  const open: ChoreRow[] = [];
  const done: ChoreRow[] = [];
  let part = open;
  for (const row of rows) {
    if (row.item === DONE_START) {
      part = done;
    } else {
      part.push({ key: row.key, occurrence: latest.get(row.key) ?? row.item, motion: row.motion });
    }
  }
  return {
    open,
    done,
    openCount: occurrences.filter((occurrence) => occurrence.completion === null).length,
    listRef: ref,
  };
}
