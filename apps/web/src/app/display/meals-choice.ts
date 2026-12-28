// meals-choice.ts: which of today's meals a display shows: the visible slots in their order, each with its meals for
// the members on screen, and the one the header names, tonight's dinner before anything else.

import type { MealEntry, MealSlot, Temporal } from "@app/shared";

/** A slot with today's meals in it. */
export interface SlotMeals {
  readonly slot: MealSlot;
  readonly entries: readonly MealEntry[];
}

/**
 * The members on screen: the header's chips narrow the display's own members (DSP-2).
 *
 * @param displayMembers - The members the display shows; null for everyone.
 * @param chips - The members the header's chips leave visible; null when none is turned off.
 * @returns Their ids, or null for everyone.
 */
export function shownMembers(
  displayMembers: readonly string[] | null,
  chips: ReadonlySet<string> | null,
): readonly string[] | null {
  if (chips === null) return displayMembers;
  return displayMembers === null ? [...chips] : displayMembers.filter((id) => chips.has(id));
}

/**
 * Today's meals by slot, in the slots' order, leaving out hidden slots and slots without a meal. A meal for particular
 * members shows while one of them is on screen; a meal for no one in particular is everyone's, so it always shows.
 *
 * @param entries - The week's meals; the week's read already leaves out hidden slots' meals.
 * @param slots - The household's slots, in their order.
 * @param today - Today in the household's zone.
 * @param shown - The members on screen, from `shownMembers`; null for everyone.
 * @returns The slots that have meals today.
 */
export function todaysMeals(
  entries: readonly MealEntry[],
  slots: readonly MealSlot[],
  today: Temporal.PlainDate,
  shown: readonly string[] | null,
): SlotMeals[] {
  const forScreen = (entry: MealEntry) =>
    shown === null ||
    entry.memberIds.length === 0 ||
    entry.memberIds.some((id) => shown.includes(id));
  return slots
    .filter((slot) => slot.visible)
    .map((slot) => ({
      slot,
      entries: entries.filter(
        (entry) => entry.slotId === slot.id && entry.date.equals(today) && forScreen(entry),
      ),
    }))
    .filter((meals) => meals.entries.length > 0);
}

/**
 * The meal the header names: tonight's dinner when there is one, else the day's first meal by slot. Slots have no
 * times, so "first" is their order.
 *
 * @param meals - Today's meals by slot, from `todaysMeals`.
 * @returns The slot with its meals and whether it is tonight's dinner; null on a day without meals.
 */
export function headerMeal(
  meals: readonly SlotMeals[],
): (SlotMeals & { readonly tonight: boolean }) | null {
  const dinner = meals.find((slotMeals) => slotMeals.slot.kind === "dinner");
  if (dinner !== undefined) return { ...dinner, tonight: true };
  const [first] = meals;
  return first === undefined ? null : { ...first, tonight: false };
}
