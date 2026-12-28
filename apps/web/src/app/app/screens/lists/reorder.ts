// reorder.ts: the arithmetic of moving an item within a list: where a dragged row lands among its neighbours, and the
// move the API takes for a new place, so a drag and the menu's Move buttons send the same intent.

import type { ListItemMove } from "@app/shared";

/** How far a pointer moves before a press on a handle becomes a drag, in pixels; less is a tap. */
export const DRAG_THRESHOLD = 4;

/**
 * The move that puts an item at a place in its run. On a grocery list the run is the item's aisle: the move names
 * neighbours from that aisle only, so it never changes the item's aisle, and "after nothing" (the list's top) is the
 * aisle's top too, since the aisle shows its items in list order.
 *
 * @param run - The ids of the run's unchecked items in order, the item's among them.
 * @param id - The item.
 * @param index - The place wanted, counted among the other items (0 is first).
 * @returns The intent (right after the item before that place, or null for the top; and the item after it, for when
 *   the first has gone meanwhile), or null when the item is already there.
 */
export function moveTo(run: readonly string[], id: string, index: number): ListItemMove | null {
  const from = run.indexOf(id);
  if (from === -1) return null;
  const others = run.filter((other) => other !== id);
  const at = Math.max(0, Math.min(index, others.length));
  if (at === from) return null;
  return { afterId: others[at - 1] ?? null, beforeId: others[at] ?? null };
}

/**
 * Where a dragged row would land.
 *
 * @param middles - The other rows' vertical middles, top to bottom, measured when the drag began.
 * @param y - The pointer's position on the same axis.
 * @returns The place among the other rows: how many of their middles are above the pointer.
 */
export function dropIndex(middles: readonly number[], y: number): number {
  return middles.filter((middle) => middle < y).length;
}
