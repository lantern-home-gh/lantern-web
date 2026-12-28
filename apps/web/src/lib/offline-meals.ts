// offline-meals.ts: a week of meals as the screens show it: the server's week with the meal writes still waiting folded
// in, in queue order, each changed entry marked as waiting. Titles and photos come from the cached recipe summaries.

// A waiting entry in a hidden slot is left out, as the server leaves out stored ones (#234's rule). Computed from the
// queue rather than written into the cache, so writes restored after a reload show the same way
// (docs/decisions/246-offline-meals.md).
"use client";

import { hashKey, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  Temporal,
  weekDays,
  type MealEntry,
  type MealEntryUpdate,
  type MealSlot,
  type MealWeek,
  type NewMealEntry,
  type RecipeSummary,
} from "@app/shared";
import { useOffline } from "./connectivity";
import { heldRead, type HeldRead } from "./offline-view";
import { usePendingWrites, type PendingWrite } from "./offline-writes";
import { useMealSlots, useMealWeek, useRecipes } from "./queries";
import { queryKeys } from "./query-keys";

/** An entry as a screen shows it: waiting for the server while a queued write changes it. */
export type MealEntryView = MealEntry & { readonly pending?: true };

/** The variables of each meal write, as offline-writes-meals.ts queues them. */
export type MealWriteVariables =
  | { readonly body: NewMealEntry }
  | { readonly entryId: string; readonly body: MealEntryUpdate }
  | { readonly entryId: string };

/**
 * The recipe an entry shows, from the cached summaries.
 *
 * @param recipeId - The recipe, or none.
 * @param recipes - The cached summaries.
 * @returns The entry's recipe, or null; a recipe not in the box shows as deleted, with no title of its own.
 */
function recipeOf(
  recipeId: string | null | undefined,
  recipes: readonly RecipeSummary[],
): MealEntry["recipe"] {
  if (recipeId === undefined || recipeId === null) return null;
  const summary = recipes.find((recipe) => recipe.id === recipeId);
  return {
    id: recipeId,
    title: summary?.title ?? "",
    photo: summary?.photo ?? null,
    deleted: summary === undefined,
  };
}

/**
 * The week with the waiting meal writes folded in. A meal moved here from another week while offline isn't in this
 * week's answer, so the other cached weeks' meals are folded too, and one of theirs shows here once a waiting write
 * brings it in; a meal created for another week and then moved here shows the same way.
 *
 * @param week - The week as the server last answered.
 * @param pending - The meal writes still waiting, in queue order.
 * @param recipes - The cached recipe summaries, for titles and photos.
 * @param slots - The cached slots; a waiting entry in a hidden one is left out.
 * @param others - The meals of the other weeks the cache holds; untouched by a waiting write, they stay out, since
 *   this week's answer is the server's word on its own days.
 * @returns The entries as the screens show them, in the week's order (date, slot, then when added).
 */
export function applyPendingMealWrites(
  week: MealWeek,
  pending: readonly PendingWrite<MealWriteVariables>[],
  recipes: readonly RecipeSummary[],
  slots: readonly MealSlot[],
  others: readonly MealEntry[] = [],
): MealEntryView[] {
  const inWeek = (date: Temporal.PlainDate) => week.days.some((day) => day.equals(date));
  const own = new Set(week.entries.map((entry) => entry.id));
  const seen = new Set(own);
  let entries: MealEntryView[] = [...week.entries];
  for (const entry of others) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    entries.push(entry);
  }
  for (const write of pending) {
    const action = write.key[2];
    const { variables } = write;
    if (action === "create" && "body" in variables && !("entryId" in variables)) {
      const { body } = variables;
      if (body.id === undefined || entries.some((entry) => entry.id === body.id)) continue;
      entries.push({
        id: body.id,
        date: body.date,
        slotId: body.slotId,
        recipe: recipeOf(body.recipeId, recipes),
        freeText: body.freeText ?? null,
        notes: body.notes ?? null,
        memberIds: [...body.memberIds],
        pending: true,
      });
    } else if (action === "update" && "entryId" in variables && "body" in variables) {
      const { entryId, body } = variables;
      entries = entries.map((entry) =>
        entry.id !== entryId
          ? entry
          : {
              ...entry,
              date: body.date ?? entry.date,
              slotId: body.slotId ?? entry.slotId,
              recipe:
                body.recipeId !== undefined
                  ? recipeOf(body.recipeId, recipes)
                  : body.freeText !== undefined
                    ? null
                    : entry.recipe,
              freeText: body.freeText ?? (body.recipeId !== undefined ? null : entry.freeText),
              notes: body.notes === undefined ? entry.notes : body.notes,
              memberIds: body.memberIds === undefined ? entry.memberIds : [...body.memberIds],
              pending: true as const,
            },
      );
    } else if (action === "delete" && "entryId" in variables) {
      entries = entries.filter((entry) => entry.id !== variables.entryId);
    }
  }
  // This week's days only, and of the other weeks' meals only those a waiting write moved here.
  entries = entries.filter(
    (entry) => inWeek(entry.date) && (own.has(entry.id) || entry.pending === true),
  );
  const order = new Map(slots.map((slot) => [slot.id, slot.sortOrder]));
  const hidden = new Set(slots.filter((slot) => !slot.visible).map((slot) => slot.id));
  return entries
    .filter((entry) => !hidden.has(entry.slotId))
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) =>
        Temporal.PlainDate.compare(a.entry.date, b.entry.date) ||
        (order.get(a.entry.slotId) ?? 0) - (order.get(b.entry.slotId) ?? 0) ||
        a.index - b.index,
    )
    .map(({ entry }) => entry);
}

/**
 * The meals of every week the cache holds but one, for {@link applyPendingMealWrites}'s `others`.
 *
 * @param client - The query client.
 * @param start - The week left out: the one being shown.
 * @returns Their meals, in no particular order.
 */
export function otherWeeksMeals(client: QueryClient, start: Temporal.PlainDate): MealEntry[] {
  const shown = hashKey(queryKeys.mealPlan.week(start.toString()));
  return client
    .getQueriesData<MealWeek>({ queryKey: [...queryKeys.mealPlan.all, "week"] })
    .flatMap(([key, week]) => (week === undefined || hashKey(key) === shown ? [] : week.entries));
}

/**
 * The week's read as the screens may show it: the week asked for, never another standing in.
 *
 * @param query - The week's query, whose data may be the week before's while it loads (`keepPreviousData`).
 * @param query.data - What it holds.
 * @param query.isPending - Whether it has no answer of its own yet.
 * @param query.isFetching - Whether a request is under way.
 * @param start - The week's first day, as asked for.
 * @param offline - Whether Lantern can't be reached.
 * @returns The week's answer, or why there is none.
 */
export function heldMealWeek(
  query: {
    readonly data: MealWeek | undefined;
    readonly isPending: boolean;
    readonly isFetching: boolean;
  },
  start: Temporal.PlainDate,
  offline: boolean,
): HeldRead<MealWeek> {
  // The server cuts the week holding the day asked for, so the answer is this week's when it holds its first day.
  return heldRead(query, (week) => week.days.some((day) => day.equals(start)), offline);
}

/**
 * A week of meals as the screens show it: the cached week, with the meal writes still waiting folded in. Another
 * week's answer never stands in for it, so a meal is never added to a day of the week before (DSP-8).
 *
 * @param start - The week's first day.
 * @param enabled - False until the week is wanted.
 * @returns The week's days (the asked-for week's, while it isn't loaded) and entries, the entries undefined while the
 *   week isn't loaded; whether it is loading; and whether it can't load offline.
 */
export function useMealWeekView(
  start: Temporal.PlainDate,
  enabled = true,
): {
  readonly days: readonly Temporal.PlainDate[];
  readonly entries: MealEntryView[] | undefined;
  readonly isPending: boolean;
  readonly unavailableOffline: boolean;
} {
  const week = heldMealWeek(useMealWeek(start, enabled), start, useOffline());
  const recipes = useRecipes(enabled);
  const slots = useMealSlots(enabled);
  const pending = usePendingWrites<MealWriteVariables>("meal_entry");
  const client = useQueryClient();
  return {
    days: week.data?.days ?? weekDays(start),
    entries:
      week.data === undefined
        ? undefined
        : applyPendingMealWrites(
            week.data,
            pending,
            recipes.data ?? [],
            slots.data ?? [],
            // Read when the queue changes, which re-renders this; with nothing waiting they change nothing.
            pending.length === 0 ? [] : otherWeeksMeals(client, start),
          ),
    isPending: week.isPending,
    unavailableOffline: week.unavailableOffline,
  };
}
