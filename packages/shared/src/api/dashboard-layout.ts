// dashboard-layout.ts: a layout of Home's cards made complete and valid: each card given its place and size on the
// 12-column grid, within its own limits, with no two cards overlapping.

// DASH-2 (#1798, docs/decisions/1797-dashboard-layout.md). Pure and shared, so the server's reads, the device's own
// layout, and the editor all place cards alike.

import {
  CARD_SIZES,
  GRID_COLUMNS,
  arrangeCards,
  type CardPlace,
  type DashboardCard,
  type DashboardEntry,
  type PlacedEntry,
} from "./dashboard";

/**
 * How many columns an arrangement from before the grid is read into, each `GRID_COLUMNS / LEGACY_COLUMNS` wide: three,
 * as a display in landscape and the app on a wide screen dealt them.
 */
export const LEGACY_COLUMNS = 3;

/**
 * A number held between two others.
 *
 * @param value - The number.
 * @param min - The least it may be.
 * @param max - The most it may be.
 * @returns It, or the nearer limit.
 */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * A place brought within the grid and the card's own limits: its size clamped to the card's smallest and largest, and
 * a card past the grid's last column moved in so it ends there.
 *
 * @param card - The card.
 * @param place - Its place as stored or written.
 * @returns The place, valid.
 */
export function clampPlace(card: DashboardCard, place: CardPlace): CardPlace {
  const { min, max } = CARD_SIZES[card];
  const width = clamp(place.width, min.width, Math.min(max.width, GRID_COLUMNS));
  const height = clamp(place.height, min.height, max.height);
  return {
    column: clamp(place.column, 1, GRID_COLUMNS - width + 1),
    row: Math.max(1, place.row),
    width,
    height,
  };
}

/**
 * Whether two places share a cell.
 *
 * @param a - One place.
 * @param b - The other.
 * @returns Whether they overlap.
 */
export function overlaps(a: CardPlace, b: CardPlace): boolean {
  return (
    a.column < b.column + b.width &&
    b.column < a.column + a.width &&
    a.row < b.row + b.height &&
    b.row < a.row + a.height
  );
}

/**
 * The first free place for a size, reading the grid row by row, top to bottom, and each row left to right.
 *
 * @param taken - The places already taken.
 * @param width - The columns needed.
 * @param height - The rows needed.
 * @returns The place.
 */
export function firstFree(taken: readonly CardPlace[], width: number, height: number): CardPlace {
  for (let row = 1; ; row += 1) {
    for (let column = 1; column + width - 1 <= GRID_COLUMNS; column += 1) {
      const place = { column, row, width, height };
      if (!taken.some((other) => overlaps(place, other))) return place;
    }
  }
}

/**
 * Whether an entry has its place and size.
 *
 * @param entry - The entry.
 * @returns Whether it has all four.
 */
function hasPlace(entry: DashboardEntry): entry is PlacedEntry {
  return (
    entry.column !== undefined &&
    entry.row !== undefined &&
    entry.width !== undefined &&
    entry.height !== undefined
  );
}

/**
 * An entry with a place, without anything else it carried.
 *
 * @param entry - The entry.
 * @param place - Its place.
 * @returns The entry, placed.
 */
function placed(entry: DashboardEntry, place: CardPlace): PlacedEntry {
  return { card: entry.card, visible: entry.visible, ...place };
}

/**
 * An arrangement from before the grid, read as the layout it showed: its shown cards dealt into `LEGACY_COLUMNS`
 * columns in turn, card i in column i mod 3 as Home dealt them before the grid (#692), each stacked under the one
 * before it in its column at its starting height, so nobody's Home moves on the upgrade. Hidden cards take the first
 * free place, where they'd go once shown, without holding it.
 *
 * @param entries - The arrangement, complete, without places.
 * @returns Every card, in the same order, placed.
 */
function fromColumns(entries: readonly DashboardEntry[]): PlacedEntry[] {
  const width = GRID_COLUMNS / LEGACY_COLUMNS;
  const nextRow = Array.from({ length: LEGACY_COLUMNS }, () => 1);
  const shown = new Map<DashboardEntry, CardPlace>();
  entries
    .filter((entry) => entry.visible)
    .forEach((entry, index) => {
      const column = index % LEGACY_COLUMNS;
      const row = nextRow[column] ?? 1;
      const place = clampPlace(entry.card, {
        column: column * width + 1,
        row,
        width,
        height: CARD_SIZES[entry.card].initial.height,
      });
      nextRow[column] = row + place.height;
      shown.set(entry, place);
    });
  const taken = [...shown.values()];
  return entries.map((entry) => {
    const place = shown.get(entry);
    if (place !== undefined) return placed(entry, place);
    const { width: w, height: h } = CARD_SIZES[entry.card].initial;
    return placed(entry, firstFree(taken, w, h));
  });
}

/**
 * A layout, complete and valid (DASH-2), in its own order:
 *
 * - every card this code knows, once: a card it doesn't list follows, shown unless it starts hidden (`arrangeCards`);
 * - an arrangement from before the grid (no card placed) read as the columns it showed (`fromColumns`);
 * - otherwise, each shown card's size clamped to its limits and moved in from past the last column, then, in the
 *   layout's order, moved down a row at a time while it overlaps a card before it;
 * - a shown card without a place put in the first free one at its starting size, after the placed ones;
 * - a hidden card keeps its place, made valid, or takes the first free one, without holding it.
 *
 * The order stays the layout's, so a reader that stacks cards in order sees them as before.
 *
 * @param entries - The layout, as stored or as written; none for the default.
 * @returns Every card, placed.
 */
export function layoutCards(entries: readonly DashboardEntry[] | undefined): PlacedEntry[] {
  const all = arrangeCards(entries);
  if (!all.some(hasPlace)) return fromColumns(all);
  const taken: CardPlace[] = [];
  const places = new Map<DashboardEntry, CardPlace>();
  for (const entry of all) {
    if (!entry.visible || !hasPlace(entry)) continue;
    let place = clampPlace(entry.card, entry);
    while (taken.some((other) => overlaps(place, other))) place = { ...place, row: place.row + 1 };
    taken.push(place);
    places.set(entry, place);
  }
  for (const entry of all) {
    if (!entry.visible || places.has(entry)) continue;
    const { width, height } = CARD_SIZES[entry.card].initial;
    const place = firstFree(taken, width, height);
    taken.push(place);
    places.set(entry, place);
  }
  return all.map((entry) => {
    const place = places.get(entry);
    if (place !== undefined) return placed(entry, place);
    if (hasPlace(entry)) return placed(entry, clampPlace(entry.card, entry));
    const { width, height } = CARD_SIZES[entry.card].initial;
    return placed(entry, firstFree(taken, width, height));
  });
}

/**
 * A layout's shown cards in reading order: by row, top to bottom, then by column, left to right, as a phone stacks them.
 *
 * @param entries - The layout, placed.
 * @returns Its shown cards, in that order.
 */
export function readingOrder(entries: readonly PlacedEntry[]): PlacedEntry[] {
  return entries
    .filter((entry) => entry.visible)
    .sort((a, b) => a.row - b.row || a.column - b.column);
}
