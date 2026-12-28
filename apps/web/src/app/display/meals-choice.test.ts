// meals-choice.test.ts: today's meals on a display: slots in order without hidden or empty ones, the member filter
// (a meal for no one always shows), and the header's pick, tonight's dinner first.

import { Temporal, type MealEntry, type MealSlot } from "@app/shared";
import { describe, expect, it } from "vitest";
import { headerMeal, shownMembers, todaysMeals } from "./meals-choice";

const TODAY = Temporal.PlainDate.from("2032-02-11");
const KIT = "00000000-0000-7000-8000-00000000000a";
const SAM = "00000000-0000-7000-8000-00000000000b";

/**
 * A slot.
 *
 * @param kind - Its kind, which is also its id here.
 * @param sortOrder - Its place.
 * @param visible - Whether it shows.
 * @returns The slot.
 */
function slot(kind: MealSlot["kind"], sortOrder: number, visible = true): MealSlot {
  return { id: kind, kind, name: null, color: "sky", sortOrder, visible };
}

/**
 * A free-text meal.
 *
 * @param slotId - Its slot.
 * @param text - What it is.
 * @param memberIds - Whom it's for.
 * @param date - Its day.
 * @returns The meal.
 */
function meal(slotId: string, text: string, memberIds: string[] = [], date = TODAY): MealEntry {
  return { id: text, date, slotId, recipe: null, freeText: text, notes: null, memberIds };
}

const SLOTS = [slot("breakfast", 0), slot("lunch", 1), slot("dinner", 2), slot("snack", 3, false)];

describe("todaysMeals", () => {
  it("MEAL-5: lists today's meals by slot in order, without hidden slots, empty ones, or other days", () => {
    const entries = [
      meal("dinner", "Tacos"),
      meal("breakfast", "Porridge"),
      meal("snack", "Apples"),
      meal("lunch", "Soup", [], TODAY.add({ days: 1 })),
    ];
    const meals = todaysMeals(entries, SLOTS, TODAY, null);
    expect(
      meals.map((slotMeals) => [
        slotMeals.slot.kind,
        slotMeals.entries.map((entry) => entry.freeText),
      ]),
    ).toEqual([
      ["breakfast", ["Porridge"]],
      ["dinner", ["Tacos"]],
    ]);
  });

  // The header's chips filter meals as they do events, but a meal for no one in particular is everyone's.
  it("MEAL-5: shows a member's meals only while they're on screen, and meals for no one always", () => {
    const entries = [
      meal("lunch", "Kit's lunch", [KIT]),
      meal("lunch", "Sam's lunch", [SAM]),
      meal("dinner", "Tacos"),
    ];
    const meals = todaysMeals(entries, SLOTS, TODAY, shownMembers(null, new Set([SAM])));
    expect(meals.flatMap((slotMeals) => slotMeals.entries.map((entry) => entry.freeText))).toEqual([
      "Sam's lunch",
      "Tacos",
    ]);
  });
});

describe("shownMembers", () => {
  it("narrows the display's members by the chips, and keeps everyone without either", () => {
    expect(shownMembers(null, null)).toBeNull();
    expect(shownMembers([KIT, SAM], null)).toEqual([KIT, SAM]);
    expect(shownMembers([KIT, SAM], new Set([SAM]))).toEqual([SAM]);
    expect(shownMembers(null, new Set([KIT]))).toEqual([KIT]);
  });
});

describe("headerMeal", () => {
  it("MEAL-5: names tonight's dinner first, else the day's first meal, else nothing", () => {
    const all = todaysMeals(
      [meal("breakfast", "Porridge"), meal("dinner", "Tacos")],
      SLOTS,
      TODAY,
      null,
    );
    expect(headerMeal(all)).toMatchObject({ tonight: true, slot: { kind: "dinner" } });
    const noDinner = todaysMeals(
      [meal("lunch", "Soup"), meal("breakfast", "Porridge")],
      SLOTS,
      TODAY,
      null,
    );
    expect(headerMeal(noDinner)).toMatchObject({ tonight: false, slot: { kind: "breakfast" } });
    expect(headerMeal([])).toBeNull();
  });
});
