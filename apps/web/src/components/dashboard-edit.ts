// dashboard-edit.ts: the layout editor's rules: a card moved or resized on the grid with the others making room, and
// the arrow keys' steps.

// Also a card shown again at the first free place, and a phone's reordered list saved moving only the cards its order
// needs to.

// DASH-2 (#1800, docs/decisions/1797-dashboard-layout.md). Pure, so they're tested alone and the pointer, the keyboard,
// and the phone's list all lay cards out alike.

import {
  GRID_COLUMNS,
  clampPlace,
  firstFree,
  overlaps,
  type CardPlace,
  type DashboardCard,
  type DashboardEntry,
  type PlacedEntry,
} from "@app/shared";

/**
 * A card's place, without the rest of its entry.
 *
 * @param entry - The entry.
 * @returns Its column, row, width, and height.
 */
export function placeOf(entry: PlacedEntry): CardPlace {
  return { column: entry.column, row: entry.row, width: entry.width, height: entry.height };
}

/**
 * The layout with one card at a new place, the shown cards it lands on making room: each other shown card, in reading
 * order, moves down a row at a time while it overlaps the moved card or one already settled. Cards it doesn't touch
 * stay where they are; hidden cards keep their places, since they hold none.
 *
 * @param layout - The layout, placed.
 * @param moved - The card at its new place.
 * @returns The layout afterwards, in the same order.
 */
function makeRoom(layout: readonly PlacedEntry[], moved: PlacedEntry): PlacedEntry[] {
  const settled: CardPlace[] = [placeOf(moved)];
  const after = new Map<DashboardCard, PlacedEntry>([[moved.card, moved]]);
  const others = layout
    .filter((entry) => entry.visible && entry.card !== moved.card)
    .sort((a, b) => a.row - b.row || a.column - b.column);
  for (const entry of others) {
    let place = placeOf(entry);
    while (settled.some((other) => overlaps(place, other))) {
      place = { ...place, row: place.row + 1 };
    }
    settled.push(place);
    after.set(entry.card, { ...entry, ...place });
  }
  return layout.map((entry) => after.get(entry.card) ?? entry);
}

/**
 * The layout with a card moved to a column and row, kept within the grid, the others making room.
 *
 * @param layout - The layout, placed.
 * @param card - The card.
 * @param column - Its new column.
 * @param row - Its new row.
 * @returns The layout afterwards; the same one when the card isn't in it.
 */
export function moveTo(
  layout: readonly PlacedEntry[],
  card: DashboardCard,
  column: number,
  row: number,
): PlacedEntry[] {
  const entry = layout.find((each) => each.card === card);
  if (entry === undefined) return [...layout];
  return makeRoom(layout, { ...entry, ...clampPlace(card, { ...placeOf(entry), column, row }) });
}

/**
 * The layout with a card resized, kept within its smallest and largest sizes and the grid (a card made wider at the
 * grid's edge moves in), the others making room.
 *
 * @param layout - The layout, placed.
 * @param card - The card.
 * @param width - Its new width in columns.
 * @param height - Its new height in rows.
 * @returns The layout afterwards; the same one when the card isn't in it.
 */
export function resizeTo(
  layout: readonly PlacedEntry[],
  card: DashboardCard,
  width: number,
  height: number,
): PlacedEntry[] {
  const entry = layout.find((each) => each.card === card);
  if (entry === undefined) return [...layout];
  return makeRoom(layout, { ...entry, ...clampPlace(card, { ...placeOf(entry), width, height }) });
}

/** The arrow keys the editor answers. */
export type ArrowKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

/**
 * Whether a key is one of the editor's arrows.
 *
 * @param key - `KeyboardEvent.key`.
 * @returns Whether it moves or resizes a card.
 */
export function isArrowKey(key: string): key is ArrowKey {
  return key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown";
}

/**
 * One step from the keyboard: an arrow moves the card a cell that way; with Shift it resizes it, right and down
 * growing it, left and up shrinking it. A step past the grid's edge or the card's limits changes nothing.
 *
 * @param layout - The layout, placed.
 * @param card - The card whose handle has the focus.
 * @param key - The arrow.
 * @param resize - Whether Shift was held.
 * @returns The layout afterwards.
 */
export function stepCard(
  layout: readonly PlacedEntry[],
  card: DashboardCard,
  key: ArrowKey,
  resize: boolean,
): PlacedEntry[] {
  const entry = layout.find((each) => each.card === card);
  if (entry === undefined) return [...layout];
  const across = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0;
  const down = key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0;
  return resize
    ? resizeTo(layout, card, entry.width + across, entry.height + down)
    : moveTo(layout, card, entry.column + across, entry.row + down);
}

/**
 * The layout with a card shown or hidden. A hidden card keeps its place, which it no longer holds; a card shown again
 * takes the first free place at its size, so it lands on nothing.
 *
 * @param layout - The layout, placed.
 * @param card - The card.
 * @param visible - Whether it shows.
 * @returns The layout afterwards.
 */
export function showOnGrid(
  layout: readonly PlacedEntry[],
  card: DashboardCard,
  visible: boolean,
): PlacedEntry[] {
  return layout.map((entry) => {
    if (entry.card !== card || entry.visible === visible) return entry;
    if (!visible) return { ...entry, visible };
    const taken = layout.filter((other) => other.visible && other.card !== card).map(placeOf);
    return { ...entry, visible, ...firstFree(taken, entry.width, entry.height) };
  });
}

/**
 * Whether two layouts are the same: every card shown or hidden alike, at the same place.
 *
 * @param a - One layout.
 * @param b - The other.
 * @returns Whether they match.
 */
export function sameLayout(a: readonly PlacedEntry[], b: readonly PlacedEntry[]): boolean {
  const byCard = new Map(b.map((entry) => [entry.card, entry]));
  return (
    a.length === b.length &&
    a.every((entry) => {
      const other = byCard.get(entry.card);
      return (
        other?.visible === entry.visible &&
        other.column === entry.column &&
        other.row === entry.row &&
        other.width === entry.width &&
        other.height === entry.height
      );
    })
  );
}

/** The grid as it's drawn, for turning a pointer's travel into cells. */
export interface GridMetrics {
  /** The grid's width on screen, in screen pixels (`getBoundingClientRect`, which counts Home's zoom). */
  readonly width: number;
  /** The gap between columns and rows, in the grid's own CSS pixels. */
  readonly gap: number;
  /** A row's height, in the grid's own CSS pixels. */
  readonly row: number;
  /** The zoom the grid is drawn at: Home's scale over 100, times any zoom around it (a preview's). */
  readonly zoom: number;
}

/**
 * How many cells a pointer's travel crosses, to the nearest. The pointer's travel and the grid's width are in screen
 * pixels, which Home's zoom has already scaled; the gap and the row are the grid's own CSS pixels, which it hasn't, so
 * they're scaled by the zoom to match. A column's pitch is the width plus one gap, over 12.
 *
 * @param dx - The pointer's travel across, in screen pixels.
 * @param dy - Its travel down, in screen pixels.
 * @param grid - The grid as drawn.
 * @returns The cells across and down, each rounded to the nearest.
 */
export function cellsCrossed(
  dx: number,
  dy: number,
  grid: GridMetrics,
): { readonly columns: number; readonly rows: number } {
  const column = (grid.width + grid.gap * grid.zoom) / GRID_COLUMNS;
  const row = (grid.row + grid.gap) * grid.zoom;
  // NOTE: `+ 0` turns Math.round's -0 into 0, so a tiny travel left reads as no move rather than a signed zero.
  return {
    columns: column > 0 ? Math.round(dx / column) + 0 : 0,
    rows: row > 0 ? Math.round(dy / row) + 0 : 0,
  };
}

/**
 * A card's place in the words a screen reader says, for the editor's live region.
 *
 * @param name - The card's name.
 * @param place - Its place.
 * @param words - The message, given the values (`app.home.customise.place`).
 * @returns "Agenda, column 1, row 1, 6 wide, 4 tall".
 */
export function placeWords(
  name: string,
  place: CardPlace,
  words: (values: {
    name: string;
    column: number;
    row: number;
    width: number;
    height: number;
  }) => string,
): string {
  return words({ name, ...place });
}

/**
 * A layout as a phone's Customise lists it: the shown cards in reading order, which is the order a phone stacks them
 * in, then the hidden ones, in theirs.
 *
 * @param layout - The layout, placed.
 * @returns Every card and whether it shows, in that order.
 */
export function phoneList(layout: readonly PlacedEntry[]): DashboardEntry[] {
  const byPlace = (a: PlacedEntry, b: PlacedEntry) => a.row - b.row || a.column - b.column;
  return [
    ...layout.filter((entry) => entry.visible).sort(byPlace),
    ...layout.filter((entry) => !entry.visible).sort(byPlace),
  ].map(({ card, visible }) => ({ card, visible }));
}

/**
 * The cards a reordering moved: those outside the longest run that kept its order, so moving one card up a place
 * names that card (or the one it passed, which is the same reorder) and nothing else.
 *
 * @param before - The cards in their order before.
 * @param after - The same cards in their order after.
 * @returns The cards that moved.
 */
export function movedCards(
  before: readonly DashboardCard[],
  after: readonly DashboardCard[],
): Set<DashboardCard> {
  const was = after.map((card) => before.indexOf(card));
  // The longest increasing run of the old places, by the simple quadratic way: Home has a handful of cards.
  const length = was.map(() => 1);
  const previous = was.map(() => -1);
  was.forEach((place, i) => {
    for (let j = 0; j < i; j += 1) {
      const lengthJ = length[j] ?? 1;
      if ((was[j] ?? 0) < place && lengthJ + 1 > (length[i] ?? 1)) {
        length[i] = lengthJ + 1;
        previous[i] = j;
      }
    }
  });
  let at = length.indexOf(Math.max(0, ...length));
  const kept = new Set<DashboardCard>();
  while (at !== -1) {
    const card = after[at];
    if (card !== undefined) kept.add(card);
    at = previous[at] ?? -1;
  }
  return new Set(after.filter((card) => !kept.has(card)));
}

/**
 * The first free place for a size that comes after another in reading order: on the same row to its right, or on a
 * later row, so a card a phone moved after another stacks after it there too.
 *
 * @param taken - The places already taken.
 * @param width - The columns needed.
 * @param height - The rows needed.
 * @param after - The place it should follow, or null to start at the top.
 * @returns The place.
 */
function firstFreeAfter(
  taken: readonly CardPlace[],
  width: number,
  height: number,
  after: CardPlace | null,
): CardPlace {
  const startRow = after?.row ?? 1;
  for (let row = startRow; ; row += 1) {
    const startColumn = after !== null && row === startRow ? after.column + 1 : 1;
    for (let column = startColumn; column + width - 1 <= GRID_COLUMNS; column += 1) {
      const place = { column, row, width, height };
      if (!taken.some((other) => overlaps(place, other))) return place;
    }
  }
}

/**
 * Whether a place comes after another in reading order: on a later row, or on the same row to its right.
 *
 * @param place - The place.
 * @param previous - The place it should follow, or null for none.
 * @returns True when it follows, or when there's nothing to follow.
 */
function follows(place: CardPlace, previous: CardPlace | null): boolean {
  return (
    previous === null ||
    place.row > previous.row ||
    (place.row === previous.row && place.column > previous.column)
  );
}

/**
 * A phone's list saved over the wide layout, moving as few cards as its order allows: a card the list didn't move or
 * show keeps its place while that still comes after the shown card before it in the list; any other shown card (one
 * it moved, showed again, or that a card moved up has to come before) takes the first free place after that card. So
 * the phone's reading order is always the list's (#2053). A card it hid keeps its place, which it no longer holds.
 *
 * @param list - The cards in the phone's order, each shown or hidden.
 * @param wide - The layout the list was made from, placed.
 * @returns The layout to save, in the list's order.
 */
export function keepPlaces(
  list: readonly DashboardEntry[],
  wide: readonly PlacedEntry[],
): PlacedEntry[] {
  const before = new Map(wide.map((entry) => [entry.card, entry]));
  const moved = movedCards(
    phoneList(wide).map((entry) => entry.card),
    list.map((entry) => entry.card),
  );
  const changed = (entry: DashboardEntry) =>
    entry.visible && (moved.has(entry.card) || before.get(entry.card)?.visible !== true);
  // Each card that may keep its place holds it from the start, so a card placed before it finds room elsewhere when
  // there is some; one that has to move after all gives its place up first.
  const taken = new Map(
    list.flatMap((entry): [DashboardCard, CardPlace][] => {
      const was = before.get(entry.card);
      return was !== undefined && entry.visible && !changed(entry)
        ? [[entry.card, placeOf(was)]]
        : [];
    }),
  );
  const placed: PlacedEntry[] = [];
  let previous: CardPlace | null = null;
  for (const entry of list) {
    const was = before.get(entry.card);
    if (was === undefined) continue;
    let place = placeOf(was);
    // NOTE: a card moved up can rarely fit between the cards it now comes between, so it goes after them in reading
    // order, and they then come before it unless they move on too. A phone stacks cards in reading order, so keeping
    // their places would undo the move there (#2053).
    if (entry.visible && (changed(entry) || !follows(place, previous))) {
      taken.delete(entry.card);
      place = firstFreeAfter([...taken.values()], was.width, was.height, previous);
      taken.set(entry.card, place);
    }
    placed.push({ card: entry.card, visible: entry.visible, ...place });
    if (entry.visible) previous = place;
  }
  return placed;
}
