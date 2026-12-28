// dashboard-arrange.ts: what the dashboard arranger edits: an arrangement of Home's cards, a card moved up or down
// one place at a time or shown or hidden, and whether a draft differs from the arrangement as saved.

// NOTE: the arranger edits order and visibility only, and its edits drop the cards' places. Every list it's used in (a
// phone's Customise, and `LayoutSettings` where a form has no room for the grid or the display stands in portrait)
// saves through `keepPlaces` (dashboard-edit.ts), which puts the places back for every card it didn't change, so no
// layout is dealt again from its order.

import type { DashboardCard, DashboardEntry } from "@app/shared";

/**
 * An arrangement without its cards' places.
 *
 * @param entries - The arrangement.
 * @returns Each card and whether it shows.
 */
export function withoutPlaces(entries: readonly DashboardEntry[]): DashboardEntry[] {
  return entries.map(({ card, visible }) => ({ card, visible }));
}

/**
 * An arrangement with one card moved, the others keeping their order; a move past either end leaves it where it is.
 *
 * @param entries - The arrangement, complete.
 * @param index - The card to move.
 * @param by - How far: -1 is up (earlier), 1 is down.
 * @returns The arrangement afterwards, without places.
 */
export function moveCard(
  entries: readonly DashboardEntry[],
  index: number,
  by: -1 | 1,
): DashboardEntry[] {
  const to = index + by;
  const moving = entries[index];
  if (moving === undefined || to < 0 || to >= entries.length) return withoutPlaces(entries);
  const rest = entries.filter((_, at) => at !== index);
  return withoutPlaces([...rest.slice(0, to), moving, ...rest.slice(to)]);
}

/**
 * An arrangement with one card shown or hidden.
 *
 * @param entries - The arrangement, complete.
 * @param card - The card.
 * @param visible - Whether it shows.
 * @returns The arrangement afterwards, without places.
 */
export function showCard(
  entries: readonly DashboardEntry[],
  card: DashboardCard,
  visible: boolean,
): DashboardEntry[] {
  return withoutPlaces(
    entries.map((entry) => (entry.card === card ? { ...entry, visible } : entry)),
  );
}

/**
 * Whether two arrangements are the same: the same cards in the same order, each shown or hidden alike.
 *
 * @param a - One arrangement.
 * @param b - The other.
 * @returns Whether they match.
 */
export function sameArrangement(
  a: readonly DashboardEntry[],
  b: readonly DashboardEntry[],
): boolean {
  return (
    a.length === b.length &&
    a.every((entry, index) => entry.card === b[index]?.card && entry.visible === b[index].visible)
  );
}
