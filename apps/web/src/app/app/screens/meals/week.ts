// week.ts: the Meals week laid out: the slots shown as rows, each day's meals in each slot, a slot's name in the
// reader's words, and the week a day falls in.

import {
  startOfWeek,
  type MealEntry,
  type MealSlot,
  type MealSlotKind,
  type Temporal,
} from "@app/shared";

/**
 * The slots the week shows, top to bottom. Hidden slots stay out, and the week from the API already leaves out their
 * entries (#244).
 *
 * @param slots - Every slot.
 * @returns The visible ones, in their order.
 */
export function shownSlots(slots: readonly MealSlot[]): MealSlot[] {
  return slots.filter((slot) => slot.visible).sort((a, b) => a.sortOrder - b.sortOrder);
}

/**
 * The key of a day's cell in a slot.
 *
 * @param day - The day.
 * @param slotId - The slot.
 * @returns A key for {@link mealCells}.
 */
export function cellKey(day: Temporal.PlainDate, slotId: string): string {
  return `${day.toString()}/${slotId}`;
}

/**
 * The week's meals by cell, each cell's in the order the week lists them.
 *
 * @param entries - The week's entries.
 * @returns The entries of each day and slot, by {@link cellKey}.
 */
export function mealCells<Entry extends MealEntry>(
  entries: readonly Entry[],
): Map<string, Entry[]> {
  const cells = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key = cellKey(entry.date, entry.slotId);
    const cell = cells.get(key);
    if (cell === undefined) cells.set(key, [entry]);
    else cell.push(entry);
  }
  return cells;
}

/**
 * A slot's name: the household's own, or its kind's in the reader's language.
 *
 * @param slot - The slot.
 * @param kindName - The kind's translated name.
 * @returns The name.
 */
export function slotName(slot: MealSlot, kindName: (kind: MealSlotKind) => string): string {
  return slot.name ?? kindName(slot.kind);
}

/**
 * A day as the week's controls name it, as the meal editor does: the weekday, the month, and the day ("Tuesday,
 * November 3" in en-US, "Tuesday 3 November" in en-GB). Without the month, en-US read "3 Tuesday".
 *
 * @param day - The day.
 * @param locale - The household's locale.
 * @returns The day's name.
 */
export function dayName(day: Temporal.PlainDate, locale: string): string {
  return day.toLocaleString(locale, { weekday: "long", month: "long", day: "numeric" });
}

/**
 * The first day of the household's week holding a day.
 *
 * @param day - The day, from `?date=` or today.
 * @param weekStart - The household's week start, 0 = Sunday to 6 = Saturday.
 * @returns The week's first day.
 */
export function weekOf(day: Temporal.PlainDate, weekStart: number): Temporal.PlainDate {
  return startOfWeek(day, weekStart);
}

/**
 * How the week lays out: a table of days by slots, or the days as rows. A display follows its orientation, seven
 * columns standing wide and a row per day standing tall; the app follows the window, the table from 64rem up.
 *
 * @param surface - The app or a display.
 * @param portrait - Whether a display stands in portrait.
 * @param wideWindow - Whether the app's window is at least 64rem wide.
 * @returns `grid` for the table, `rows` for the days as rows.
 */
export function weekLayout(
  surface: "app" | "display",
  portrait: boolean,
  wideWindow: boolean,
): "grid" | "rows" {
  if (surface === "display") return portrait ? "rows" : "grid";
  return wideWindow ? "grid" : "rows";
}
