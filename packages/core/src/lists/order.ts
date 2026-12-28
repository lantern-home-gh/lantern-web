// order.ts: where a moved list item goes, as pure functions: a sort key between two neighbours, and the place an intent
// ("after this item", "before that one") names among the items as they are now.

/** The smallest gap a midpoint may split; below it the list is renumbered first. */
export const MIN_GAP = 1e-6;

/**
 * A sort key between two neighbours.
 *
 * @param before - The key of the item above, or null at the top.
 * @param after - The key of the item below, or null at the bottom.
 * @returns The midpoint, one past an end, or 0 on an empty list; null when the gap is too small to split, and the
 *   list needs renumbering first.
 */
export function keyBetween(before: number | null, after: number | null): number | null {
  if (before === null && after === null) return 0;
  if (before === null) return (after ?? 0) - 1;
  if (after === null) return before + 1;
  if (after - before < MIN_GAP) return null;
  return (before + after) / 2;
}

/** A move's intent, as the client sends it. */
export interface MoveIntent {
  /** Right after this item; null for the top. */
  readonly afterId: string | null;
  /** Right before this item, when `afterId`'s item has gone; null for the bottom. */
  readonly beforeId?: string | null;
}

/**
 * The position an intent names among the other items, as they are now. "After" wins; if that item has gone, "before";
 * if that one has gone too, nowhere, and the item stays put. So a move replayed, or made at the same time as another,
 * still lands where its person meant, or does nothing.
 *
 * @param others - The other items' ids, in order.
 * @param intent - The move.
 * @returns The index to insert at among `others`, or null to stay put.
 */
export function placeOf(others: readonly string[], intent: MoveIntent): number | null {
  if (intent.afterId === null) return 0;
  const after = others.indexOf(intent.afterId);
  if (after >= 0) return after + 1;
  if (intent.beforeId === undefined) return null;
  if (intent.beforeId === null) return others.length;
  const before = others.indexOf(intent.beforeId);
  return before >= 0 ? before : null;
}
