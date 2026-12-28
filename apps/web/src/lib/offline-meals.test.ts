// offline-meals.test.ts: the week's overlay: waiting creates, changes, and deletes show at once, in the week's order,
// with titles and photos from the cached recipes; a meal moved out of the week leaves it, and one moved in arrives.

// A waiting meal in a hidden slot is left out, as the server leaves out stored ones (#234's rule). The week itself is
// never the week before's standing in (#1341).

import { QueryClient } from "@tanstack/react-query";
import {
  Temporal,
  type MealEntry,
  type MealSlot,
  type MealWeek,
  type RecipeSummary,
} from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  applyPendingMealWrites,
  heldMealWeek,
  otherWeeksMeals,
  type MealWriteVariables,
} from "./offline-meals";
import { queryKeys } from "./query-keys";
import type { PendingWrite } from "./offline-writes";

const DINNER = "0190f3a0-0000-7000-8000-0000000000d1";
const BREAKFAST = "0190f3a0-0000-7000-8000-0000000000d2";
const SOUP = "0190f3a0-0000-7000-8000-0000000000a1";
const STORED = "0190f3a0-0000-7000-8000-0000000000e1";
const NEW = "0190f3a0-0000-7000-8000-0000000000e2";
const LATER = "0190f3a0-0000-7000-8000-0000000000e3";

const start = Temporal.PlainDate.from("2031-03-10");
const day = (n: number) => start.add({ days: n });

const slots: MealSlot[] = [
  { id: BREAKFAST, kind: "breakfast", name: null, color: "sunflower", sortOrder: 0, visible: true },
  { id: DINNER, kind: "dinner", name: null, color: "coral", sortOrder: 2, visible: true },
];
const recipes: RecipeSummary[] = [
  {
    id: SOUP,
    title: "Soup",
    sourceHost: null,
    servings: 4,
    totalMinutes: 30,
    tags: [],
    favorite: false,
    ratingSummary: { average: null, count: 0, mine: null },
    lastMadeOn: null,
    timesMade: 0,
    photo: {
      id: SOUP,
      displayUrl: "/api/v1/media/d",
      thumbUrl: "/api/v1/media/t",
      width: 10,
      height: 10,
    },
    ingredientNames: [],
  },
];
const week: MealWeek = {
  start,
  days: Array.from({ length: 7 }, (_, n) => day(n)),
  entries: [
    {
      id: STORED,
      date: day(1),
      slotId: DINNER,
      recipe: null,
      freeText: "Fish",
      notes: null,
      memberIds: [],
    },
  ],
};

/**
 * A waiting write.
 *
 * @param action - create, update, or delete.
 * @param variables - What it was made with.
 * @returns The write as the queue lists it.
 */
const write = (
  action: string,
  variables: MealWriteVariables,
): PendingWrite<MealWriteVariables> => ({
  key: ["offline-write", "meal_entry", action],
  variables,
});

describe("applyPendingMealWrites", () => {
  it("APP-3: shows a waiting meal at once, its recipe from the cached box, in slot order", () => {
    const shown = applyPendingMealWrites(
      week,
      [
        write("create", {
          body: { id: NEW, date: day(1), slotId: BREAKFAST, recipeId: SOUP, memberIds: [] },
        }),
      ],
      recipes,
      slots,
    );
    expect(shown.map((entry) => [entry.id, entry.pending ?? false])).toEqual([
      [NEW, true],
      [STORED, false],
    ]);
    expect(shown[0]?.recipe).toEqual({
      id: SOUP,
      title: "Soup",
      photo: recipes[0]?.photo,
      deleted: false,
    });
  });

  it("APP-3: applies a waiting change, and a move out of the week takes the meal away", () => {
    const changed = applyPendingMealWrites(
      week,
      [write("update", { entryId: STORED, body: { recipeId: SOUP, notes: "Big pot" } })],
      recipes,
      slots,
    );
    expect(changed[0]).toMatchObject({
      freeText: null,
      recipe: { title: "Soup" },
      notes: "Big pot",
      pending: true,
    });
    const moved = applyPendingMealWrites(
      week,
      [write("update", { entryId: STORED, body: { date: day(9) } })],
      recipes,
      slots,
    );
    expect(moved).toEqual([]);
  });

  it("APP-3: hides a meal waiting to be deleted, and ignores a create for another week", () => {
    expect(
      applyPendingMealWrites(week, [write("delete", { entryId: STORED })], recipes, slots),
    ).toEqual([]);
    const elsewhere = applyPendingMealWrites(
      week,
      [
        write("create", {
          body: { id: NEW, date: day(8), slotId: DINNER, freeText: "Later", memberIds: [] },
        }),
      ],
      recipes,
      slots,
    );
    expect(elsewhere.map((entry) => entry.id)).toEqual([STORED]);
  });

  it("MEAL-1: leaves out a waiting meal in a slot hidden since", () => {
    const hiddenBreakfast = slots.map((slot) =>
      slot.id === BREAKFAST ? { ...slot, visible: false } : slot,
    );
    const shown = applyPendingMealWrites(
      week,
      [
        write("create", {
          body: { id: NEW, date: day(2), slotId: BREAKFAST, freeText: "Eggs", memberIds: [] },
        }),
      ],
      recipes,
      hiddenBreakfast,
    );
    expect(shown.map((entry) => entry.id)).toEqual([STORED]);
  });
});

describe("applyPendingMealWrites with the other cached weeks", () => {
  // Next week's cached meal, Tacos on its Wednesday.
  const nextWeeks: MealEntry = {
    id: LATER,
    date: day(9),
    slotId: DINNER,
    recipe: null,
    freeText: "Tacos",
    notes: null,
    memberIds: [],
  };

  // The overlay only knew this week's meals, so a meal moved here offline showed nowhere until it synced (#1341).
  it("DSP-8: a meal moved here from another week while offline arrives, waiting", () => {
    const shown = applyPendingMealWrites(
      week,
      [write("update", { entryId: LATER, body: { date: day(2) } })],
      recipes,
      slots,
      [nextWeeks],
    );
    expect(shown.map((entry) => [entry.id, entry.date.toString(), entry.pending ?? false])).toEqual(
      [
        [STORED, day(1).toString(), false],
        [LATER, day(2).toString(), true],
      ],
    );
  });

  it("DSP-8: a meal made for another week and then moved here arrives too", () => {
    const shown = applyPendingMealWrites(
      week,
      [
        write("create", {
          body: { id: NEW, date: day(8), slotId: DINNER, freeText: "Later", memberIds: [] },
        }),
        write("update", { entryId: NEW, body: { date: day(3) } }),
      ],
      recipes,
      slots,
    );
    expect(shown.map((entry) => entry.id)).toEqual([STORED, NEW]);
  });

  // The server's answer is the word on its own days; another week's cached copy can't add to them unless a write did.
  it("leaves out the other weeks' meals no waiting write moved here, even on this week's days", () => {
    const stale: MealEntry = { ...nextWeeks, date: day(4) };
    expect(applyPendingMealWrites(week, [], recipes, slots, [stale]).map((e) => e.id)).toEqual([
      STORED,
    ]);
  });
});

describe("otherWeeksMeals", () => {
  it("gives the meals of every cached week but the one shown", () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.mealPlan.week(start.toString()), week);
    const next: MealWeek = {
      start: day(7),
      days: Array.from({ length: 7 }, (_, n) => day(7 + n)),
      entries: week.entries.map((entry) => ({ ...entry, id: LATER, date: day(9) })),
    };
    client.setQueryData(queryKeys.mealPlan.week(day(7).toString()), next);
    expect(otherWeeksMeals(client, start).map((entry) => entry.id)).toEqual([LATER]);
  });
});

describe("heldMealWeek", () => {
  const nextStart = day(7);

  it("DSP-8: offline, the week before never stands in for the week asked for", () => {
    expect(
      heldMealWeek({ data: week, isPending: false, isFetching: false }, nextStart, true),
    ).toEqual({ data: undefined, isPending: false, unavailableOffline: true });
  });

  it("DSP-8: online, the week before reads as loading while the week loads", () => {
    expect(
      heldMealWeek({ data: week, isPending: false, isFetching: true }, nextStart, false),
    ).toEqual({ data: undefined, isPending: true, unavailableOffline: false });
  });

  it("takes the server's week holding the day asked for", () => {
    expect(
      heldMealWeek({ data: week, isPending: false, isFetching: false }, start, true).data,
    ).toBe(week);
  });
});
