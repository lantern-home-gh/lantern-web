// use-leaving.ts: a list's rows as they come and go: a row that leaves stays on screen for its exit, and one that joins
// is marked for its entrance, so completing a to-do or a chore never makes a row vanish in one frame (#693).
"use client";

import { useEffect, useState } from "react";

/**
 * How long a leaving row stays, in ms: its hold, shown done while its check bursts, then its collapse. It matches
 * `row-leave` in globals.css; a row kept a little longer is already collapsed and out of sight.
 */
export const LEAVE_MS = 900;

/** How a row is shown: as it was, joining the list, or leaving it. */
export type RowMotion = "staying" | "entering" | "leaving";

/** A row on screen: its key, its item, and how it moves. */
export interface ShownRow<T> {
  readonly key: string;
  readonly item: T;
  readonly motion: RowMotion;
}

/** A row that left: its item as last seen, and the key of the row it followed (null for the first). */
interface LeavingRow<T> {
  readonly key: string;
  readonly item: T;
  readonly after: string | null;
}

/** What the hook remembers between changes to the list's keys. */
export interface RowsMemory<T> {
  /** The list's keys, in order, as last seen. */
  readonly keys: readonly string[];
  /** The list's items when its keys last changed: where a row that leaves takes its last look from. */
  readonly items: readonly T[];
  readonly leaving: readonly LeavingRow<T>[];
  /**
   * Rows that joined after the list was first seen; the first rows never animate in. A list seen empty with nothing
   * leaving counts as not seen yet, since the screens render an empty list while their data loads (#698), unless its
   * caller said its data had loaded ({@link RowsMemory.loaded}).
   */
  readonly entering: readonly string[];
  /** Whether the list's data had loaded when it was last seen, so an empty list is empty rather than on its way. */
  readonly loaded: boolean;
}

/**
 * The memory of a list first seen: nothing leaving or joining.
 *
 * @param items - The list.
 * @param keyOf - A row's key.
 * @param loaded - Whether the list's data has loaded; unknown, as by default, an empty list may still be loading.
 * @returns The memory.
 */
export function rememberRows<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  loaded = false,
): RowsMemory<T> {
  return { keys: items.map(keyOf), items, leaving: [], entering: [], loaded };
}

/**
 * The rows to show: the list's items in order, marked entering or staying, with each leaving row put back after the
 * row it followed, so it leaves from where it was.
 *
 * @param memory - What the hook remembers.
 * @param items - The list now.
 * @param keyOf - A row's key.
 * @returns The rows.
 */
export function shownRows<T>(
  memory: RowsMemory<T>,
  items: readonly T[],
  keyOf: (item: T) => string,
): ShownRow<T>[] {
  const entering = new Set(memory.entering);
  const rows: ShownRow<T>[] = items.map((item) => {
    const key = keyOf(item);
    return { key, item, motion: entering.has(key) ? "entering" : "staying" };
  });
  for (const row of memory.leaving) {
    // A row whose neighbour is gone too leads the list rather than vanishing.
    const at = row.after === null ? 0 : rows.findIndex((shown) => shown.key === row.after) + 1;
    rows.splice(at, 0, { key: row.key, item: row.item, motion: "leaving" });
  }
  return rows;
}

/**
 * The memory after the list's keys change: rows no longer in it start leaving, rows back in it stop leaving and come
 * in again, and new rows come in, unless the list was empty with nothing leaving and not known to have loaded: then it
 * is its data arriving, and its first rows stay put (so the first to-do added to an empty list doesn't grow in either).
 *
 * @param memory - What the hook remembered.
 * @param items - The list now.
 * @param keyOf - A row's key.
 * @param loaded - Whether the list's data has loaded now.
 * @returns The new memory.
 */
export function nextMemory<T>(
  memory: RowsMemory<T>,
  items: readonly T[],
  keyOf: (item: T) => string,
  loaded = false,
): RowsMemory<T> {
  const keys = items.map(keyOf);
  const present = new Set(keys);
  const before = shownRows(memory, memory.items, keyOf);
  const left = before.flatMap((row, index): LeavingRow<T>[] =>
    row.motion === "leaving" || present.has(row.key)
      ? []
      : [
          {
            key: row.key,
            item: row.item,
            after: index === 0 ? null : (before[index - 1]?.key ?? null),
          },
        ],
  );
  const known = new Set(memory.keys);
  const loading = memory.keys.length === 0 && memory.leaving.length === 0 && !memory.loaded;
  return {
    keys,
    items,
    leaving: [...memory.leaving.filter((row) => !present.has(row.key)), ...left],
    entering: loading
      ? []
      : [
          ...memory.entering.filter((key) => present.has(key)),
          ...keys.filter((key) => !known.has(key) && !memory.entering.includes(key)),
        ],
    loaded,
  };
}

/**
 * The memory once the given leaving rows have finished their exit.
 *
 * @param memory - What the hook remembers.
 * @param done - The keys whose exit is over.
 * @returns The memory without them.
 */
export function forgetLeft<T>(memory: RowsMemory<T>, done: ReadonlySet<string>): RowsMemory<T> {
  return { ...memory, leaving: memory.leaving.filter((row) => !done.has(row.key)) };
}

/**
 * A list's rows with their motion: pass the list as it is now, and render the rows this returns, a leaving row as done
 * with the `row-leave` class and an entering one with `row-enter`.
 *
 * The memory changes only when the list's keys change, while rendering (React's way of adjusting state to new props),
 * so a row that leaves is never committed without its exit, and keeps its own state (its check's burst) as it goes.
 * Comparing keys, not items, keeps a caller that builds its list anew on every render from rendering forever.
 *
 * @param items - The list now.
 * @param keyOf - A row's key, stable for the row.
 * @param loaded - Whether the list's data has loaded, for a list whose first row should grow in once it has, such as
 *   To-dos' Done section (#801); left out, a list that was empty takes its first rows as its data arriving.
 * @returns The rows to render.
 */
export function useLeaving<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  loaded = false,
): readonly ShownRow<T>[] {
  const [memory, setMemory] = useState(() => rememberRows(items, keyOf, loaded));
  const keys = items.map(keyOf);
  let current = memory;
  if (
    loaded !== memory.loaded ||
    keys.length !== memory.keys.length ||
    keys.some((key, index) => key !== memory.keys[index])
  ) {
    current = nextMemory(memory, items, keyOf, loaded);
    setMemory(current);
  }
  const leaving = current.leaving.map((row) => row.key).join("\n");
  useEffect(() => {
    if (leaving === "") return undefined;
    const done = new Set(leaving.split("\n"));
    // NOTE: one timer for the rows leaving now: a row that starts leaving later restarts it, which keeps an earlier
    // row a little past its exit, already collapsed and out of sight.
    const timer = setTimeout(() => {
      setMemory((remembered) => forgetLeft(remembered, done));
    }, LEAVE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [leaving]);
  return shownRows(current, items, keyOf);
}

/**
 * The class a row's wrapper takes for its motion: `row-leave`, `row-enter`, or none (globals.css).
 *
 * @param motion - How the row moves.
 * @returns The class, or undefined for a row staying put.
 */
export function motionClass(motion: RowMotion): string | undefined {
  if (motion === "leaving") return "row-leave";
  if (motion === "entering") return "row-enter";
  return undefined;
}
