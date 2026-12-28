// week.test.ts: the Meals week's layout: only visible slots, in order; meals grouped by day and slot in the week's
// order; slot and day names; the week a day falls in for either week start; and a table or rows, by surface and size.

import { Temporal, type MealEntry, type MealSlot } from "@app/shared";
import { describe, expect, it } from "vitest";
import { cellKey, dayName, mealCells, shownSlots, slotName, weekLayout, weekOf } from "./week";

/**
 * A slot.
 *
 * @param id - Its id.
 * @param kind - Its kind.
 * @param sortOrder - Its place.
 * @param visible - Whether it shows.
 * @returns The slot.
 */
const slot = (id: string, kind: MealSlot["kind"], sortOrder: number, visible = true): MealSlot => ({
  id,
  kind,
  name: null,
  color: "sunflower",
  sortOrder,
  visible,
});

/**
 * A free-text entry.
 *
 * @param id - Its id.
 * @param date - Its day.
 * @param slotId - Its slot.
 * @returns The entry.
 */
const entry = (id: string, date: string, slotId: string): MealEntry => ({
  id,
  date: Temporal.PlainDate.from(date),
  slotId,
  recipe: null,
  freeText: id,
  notes: null,
  memberIds: [],
});

describe("shownSlots", () => {
  it("MEAL-1: keeps the visible slots, in their order", () => {
    const slots = [
      slot("snack", "snack", 3, false),
      slot("dinner", "dinner", 2),
      slot("breakfast", "breakfast", 0),
    ];
    expect(shownSlots(slots).map((s) => s.id)).toEqual(["breakfast", "dinner"]);
  });
});

describe("mealCells", () => {
  it("MEAL-2: groups meals by day and slot, keeping the week's order", () => {
    const cells = mealCells([
      entry("pasta", "2032-02-09", "dinner"),
      entry("salad", "2032-02-09", "dinner"),
      entry("toast", "2032-02-10", "breakfast"),
    ]);
    expect(
      cells.get(cellKey(Temporal.PlainDate.from("2032-02-09"), "dinner"))?.map((e) => e.id),
    ).toEqual(["pasta", "salad"]);
    expect(cells.get(cellKey(Temporal.PlainDate.from("2032-02-09"), "breakfast"))).toBeUndefined();
  });
});

describe("slotName", () => {
  it("uses the household's name, or the kind's", () => {
    const names = (kind: string) => `kind:${kind}`;
    expect(slotName(slot("a", "lunch", 0), names)).toBe("kind:lunch");
    expect(slotName({ ...slot("b", "other", 0), name: "Packed lunch" }, names)).toBe(
      "Packed lunch",
    );
  });
});

describe("dayName", () => {
  // "Add 3 Tuesday to groceries": a weekday and a day alone read backwards in en-US.
  it("MEAL-1: names the weekday, the month, and the day in the locale's order", () => {
    const tuesday = Temporal.PlainDate.from("2026-11-03");
    expect(dayName(tuesday, "en-US")).toBe("Tuesday, November 3");
    expect(dayName(tuesday, "en-GB")).toBe("Tuesday 3 November");
  });
});

describe("weekOf", () => {
  it("finds the week's first day for a Monday or a Sunday start", () => {
    const wednesday = Temporal.PlainDate.from("2032-02-11");
    expect(weekOf(wednesday, 1).toString()).toBe("2032-02-09");
    expect(weekOf(wednesday, 0).toString()).toBe("2032-02-08");
  });
});

describe("weekLayout", () => {
  // A display follows its orientation, whatever its width in rem; the app follows its window.
  it("MEAL-1: lays a display out by orientation, and the app by its window", () => {
    expect(weekLayout("display", false, false)).toBe("grid");
    expect(weekLayout("display", true, true)).toBe("rows");
    expect(weekLayout("app", false, true)).toBe("grid");
    expect(weekLayout("app", false, false)).toBe("rows");
  });
});
