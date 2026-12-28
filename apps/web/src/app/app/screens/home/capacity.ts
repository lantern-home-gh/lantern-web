// capacity.ts: how much each of Home's cards shows for the rows its layout gives it, so a taller card shows more and a
// shorter one fewer, with "+N more" where a list is cut, rather than spilling out of its box (#1799).

// A grid row is 5rem at 100% (`.home-cards` in globals.css), with 1rem between rows. The numbers here are what fits a
// card's box in its own lines; the box still clips, fades, and scrolls inside where a line wraps, so they only have to
// be close. The agenda measures its box instead (`daysThatFit`, `useDaysThatFit`), since its days are where the room
// is (#1814).

/**
 * A number held between two others.
 *
 * @param value - The number.
 * @param min - The least.
 * @param max - The most.
 * @returns It, or the nearer limit.
 */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * The room in a card's box for its own lines, in rem: the box's rows and the gaps between them, less the card's
 * padding (2rem), its title row (about 1.75rem), the gap under it (0.625rem), and the fade at its foot (1.5rem).
 *
 * @param rows - The card's height in rows.
 * @returns The room, in rem.
 */
export function bodyRoomRem(rows: number): number {
  return rows * 6 - 1 - 2 - 1.75 - 0.625 - 1.5;
}

/** The most days after today the agenda shows: two weeks, so a tall card goes on into the next one (#1814). */
export const AGENDA_MAX_DAYS_AHEAD = 14;

/** Past this many days the agenda's list is more than the week ahead, and is headed Coming up. */
export const AGENDA_WEEK = 7;

/**
 * The days after today the agenda shows where it can't measure its box: stacked, on a phone or a display in portrait,
 * where the card is its natural height, and before the first measure. Three at its starting six rows, as before the
 * grid, one fewer for each row less, and one more for each row more, up to a week.
 *
 * @param rows - The card's height in rows.
 * @returns The days ahead.
 */
export function agendaDaysAhead(rows: number): number {
  return clamp(rows - 3, 0, AGENDA_WEEK);
}

/**
 * How many days of the week ahead fit the room under Today (#1814): none unless its heading and one line fit, then as
 * many whole lines as fit under the heading, up to the most. Everything is measured in the same units (screen pixels,
 * which count Home's scale and a display's text size alike).
 *
 * @param room - The room from the top of the week ahead to the box's foot, above its fade.
 * @param heading - The heading's height, its margins included.
 * @param line - One day's line's height, its border included.
 * @param max - The most days to show.
 * @returns The days that fit.
 */
export function daysThatFit(
  room: number,
  heading: number,
  line: number,
  max = AGENDA_MAX_DAYS_AHEAD,
): number {
  if (line <= 0 || room < heading + line) return 0;
  return Math.min(max, Math.floor((room - heading) / line));
}

/**
 * The to-dos the card lists: two to a row, less the title's.
 *
 * @param rows - The card's height in rows.
 * @returns How many, at least one.
 */
export function todosShown(rows: number): number {
  return Math.max(1, rows * 2 - 2);
}

/**
 * The countdowns the card lists: three at its starting two rows, as before the grid, two more for each row more, up to
 * ten.
 *
 * @param rows - The card's height in rows.
 * @returns How many.
 */
export function countdownsShown(rows: number): number {
  return clamp(rows * 2 - 1, 1, 10);
}

/**
 * The grocery card's next items and the lines they may take: as many 1.5rem lines as its box holds (#1814: a line a
 * row left most of a tall card empty), and about four names to a line, so the lines are full.
 *
 * @param rows - The card's height in rows.
 * @returns How many items to name, and how many lines they may wrap to.
 */
export function groceryShown(rows: number): { readonly items: number; readonly lines: number } {
  const lines = Math.max(1, Math.floor(bodyRoomRem(rows) / 1.5));
  return { items: lines * 4, lines };
}

/** From this size up the grocery card shows its items as rows, each checkable, rather than a line of names (#1815). */
export const GROCERY_ROWS_FROM = { width: 4, height: 4 } as const;

/** From this many rows up the grocery card's rows stand under their categories' headings. */
export const GROCERY_HEADINGS_FROM = 6;

/**
 * Which way the grocery card shows its items: as a line of names while it's small, as rows from
 * `GROCERY_ROWS_FROM` up, where a row has the width for its amount, note, and person and there's height for a few.
 *
 * @param columns - The card's width in columns.
 * @param rows - Its height in rows.
 * @returns "names" or "rows".
 */
export function groceryView(columns: number, rows: number): "names" | "rows" {
  return columns >= GROCERY_ROWS_FROM.width && rows >= GROCERY_ROWS_FROM.height ? "rows" : "names";
}

/**
 * Whether the grocery card's rows stand under category headings: from `GROCERY_HEADINGS_FROM` rows up, where they
 * don't take the room of more than a row or two.
 *
 * @param rows - The card's height in rows.
 * @returns True for headings.
 */
export function groceryHeadings(rows: number): boolean {
  return rows >= GROCERY_HEADINGS_FROM;
}

/**
 * The grocery rows a stacked card shows, where it can't measure a box: two to a row, less the title's, as the to-dos
 * card's are.
 *
 * @param rows - The card's height in rows.
 * @returns How many rows.
 */
export function groceryRowsEstimate(rows: number): number {
  return Math.max(1, rows * 2 - 2);
}

/** From this size up the to-dos card lists every open to-do under its due heading, and adds one (#1816). */
export const TODOS_LARGE_FROM = { width: 4, height: 5 } as const;

/**
 * Whether the to-dos card is large: from `TODOS_LARGE_FROM` up, where the add row has the width for its field, list,
 * people, and day, and the height to leave a few rows under it. Smaller, it keeps today's to-dos (`homeTodos`).
 *
 * @param columns - The card's width in columns.
 * @param rows - Its height in rows.
 * @returns True for the large card.
 */
export function todosLarge(columns: number, rows: number): boolean {
  return columns >= TODOS_LARGE_FROM.width && rows >= TODOS_LARGE_FROM.height;
}

/** A group of items under a heading. */
export interface ItemGroup<Item> {
  readonly key: string;
  readonly items: readonly Item[];
}

/** The sizes groups are fitted by, in one unit: the room, a row, a heading, and the "+N more" line. */
export interface GroupSizes {
  readonly room: number;
  readonly row: number;
  readonly heading: number;
  readonly more: number;
}

/**
 * Groups of items fitted to a room, in their order: each row takes a row's height, and the first row of a group its
 * heading's as well where there are headings; a group cut short keeps the rows that fit. When not every row fits, the
 * room for the "+N more" line is kept back first, so the line fits under the last row.
 *
 * @param groups - The groups, in order.
 * @param sizes - The room and the sizes, in one unit (screen pixels, or rows with a row of 1 for an estimate).
 * @param headings - Whether each group stands under a heading.
 * @returns The groups that fit, none of them empty, and how many rows were left out.
 */
export function fitGroups<Item>(
  groups: readonly ItemGroup<Item>[],
  sizes: GroupSizes,
  headings: boolean,
): { readonly groups: ItemGroup<Item>[]; readonly more: number } {
  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  const pack = (budget: number) => {
    const out: ItemGroup<Item>[] = [];
    let used = 0;
    let count = 0;
    for (const group of groups) {
      const items: Item[] = [];
      for (const item of group.items) {
        const cost = sizes.row + (headings && items.length === 0 ? sizes.heading : 0);
        if (used + cost > budget) break;
        used += cost;
        items.push(item);
      }
      if (items.length > 0) out.push({ key: group.key, items });
      count += items.length;
      if (items.length < group.items.length) break;
    }
    return { out, count };
  };
  let packed = pack(sizes.room);
  if (packed.count < total) packed = pack(sizes.room - sizes.more);
  return { groups: packed.out, more: total - packed.count };
}

/**
 * A list cut to what fits, with how many were left out, for a "+N more".
 *
 * @param items - The whole list.
 * @param fits - How many fit.
 * @returns The items shown, and how many more there are.
 */
export function cutTo<Item>(
  items: readonly Item[],
  fits: number,
): { readonly shown: readonly Item[]; readonly more: number } {
  return { shown: items.slice(0, fits), more: Math.max(0, items.length - fits) };
}
