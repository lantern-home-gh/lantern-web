// offline-writes-meals.ts: meal-entry writes as queued writes: made offline they pause, replay in order after a reload,
// and show at once through the week's overlay (offline-meals.ts).

// Each request is built from its variables alone, so a write restored from IndexedDB sends exactly what was made.
// Recipes, import, slots, templates, repeat, and adding to groceries stay online only
// (docs/decisions/246-offline-meals.md). The queue is offline-writes.ts.
"use client";

import type { QueryClient } from "@tanstack/react-query";
import {
  apiFetch,
  mealEntrySchema,
  mealEntryUpdateSchema,
  newMealEntrySchema,
  newUuidv7,
  type MealEntry,
  type MealEntryUpdate,
  type MealWeek,
  type NewMealEntry,
} from "@app/shared";
import * as z from "zod";
import { requestRefresh } from "./change-stream";
import { QUEUED_DEFAULTS, sendQueued, useOfflineWrite, type Queued } from "./offline-writes";
import { queryKeys } from "./query-keys";

/** The meal writes, by mutation key. These never change: a write queued under a key replays under it. */
export const MEAL_WRITES = {
  createEntry: ["offline-write", "meal_entry", "create"],
  updateEntry: ["offline-write", "meal_entry", "update"],
  deleteEntry: ["offline-write", "meal_entry", "delete"],
} as const;

type CreateEntryVariables = { readonly body: NewMealEntry } & Queued;
type UpdateEntryVariables = { readonly entryId: string; readonly body: MealEntryUpdate } & Queued;
type DeleteEntryVariables = { readonly entryId: string } & Queued;

/**
 * Puts the server's entry into every cached week, in place of its waiting copy, so it doesn't vanish between leaving
 * the queue and the week's refetch; a week it moved out of loses it.
 *
 * @param client - The query client.
 * @param saved - The entry as the server answered.
 */
function mergeEntry(client: QueryClient, saved: MealEntry): void {
  for (const [key, week] of client.getQueriesData<MealWeek>({ queryKey: queryKeys.mealPlan.all })) {
    if (week === undefined || !("entries" in week)) continue;
    const others = week.entries.filter((entry) => entry.id !== saved.id);
    const inWeek = week.days.some((day) => day.equals(saved.date));
    client.setQueryData<MealWeek>(key, { ...week, entries: inWeek ? [...others, saved] : others });
  }
}

/**
 * Registers what each meal write does, so a write restored from the offline cache can run after a reload. Called
 * once per query client, before the cache is restored.
 *
 * @param client - The query client.
 */
export function registerMealWrites(client: QueryClient): void {
  // Every write ends by refetching the weeks, which brings the server's order and anything the overlay can't know; in
  // one batch with the write's notice (`requestRefresh`).
  const settle = () => requestRefresh(client, [queryKeys.mealPlan.all]);
  client.setMutationDefaults<MealEntry, Error, CreateEntryVariables>(MEAL_WRITES.createEntry, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(mealEntrySchema, "/meal-entries", {
          method: "POST",
          body: v.body,
          headers,
          signal,
        }),
      ),
    onSuccess: (saved) => {
      mergeEntry(client, saved);
    },
    onSettled: settle,
  });
  client.setMutationDefaults<MealEntry, Error, UpdateEntryVariables>(MEAL_WRITES.updateEntry, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(mealEntrySchema, `/meal-entries/${v.entryId}`, {
          method: "PATCH",
          body: v.body,
          headers,
          signal,
        }),
      ),
    onSuccess: (saved) => {
      mergeEntry(client, saved);
    },
    onSettled: settle,
  });
  client.setMutationDefaults<undefined, Error, DeleteEntryVariables>(MEAL_WRITES.deleteEntry, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(z.undefined(), `/meal-entries/${v.entryId}`, {
          method: "DELETE",
          headers,
          signal,
        }),
      ),
    onSettled: settle,
  });
}

/**
 * A new meal's body as it queues: checked as the API checks it, with an id minted here. NOTE: checked by encoding to
 * the wire form and decoding back, not by `parse` alone: the body holds decoded values (a `Temporal.PlainDate`), which
 * `parse` reads as wire text and refuses (#319). The round trip also gives the canonical body (trimmed, defaults).
 *
 * @param input - The meal, without an id.
 * @returns The body to queue, its id always set.
 * @throws ZodError for a body the API would refuse.
 */
export function newEntryBody(input: Omit<NewMealEntry, "id">): NewMealEntry & { id: string } {
  const id = newUuidv7();
  return { ...newMealEntrySchema.parse(newMealEntrySchema.encode({ ...input, id })), id };
}

/**
 * A change to a meal as it queues, checked the same way as {@link newEntryBody}.
 *
 * @param patch - The changed fields.
 * @returns The body to queue.
 * @throws ZodError for a change the API would refuse.
 */
export function entryPatchBody(patch: MealEntryUpdate): MealEntryUpdate {
  return mealEntryUpdateSchema.parse(mealEntryUpdateSchema.encode(patch));
}

/**
 * The queued meal writes for a screen. Bodies are checked with the shared schemas before they queue, so a write that
 * could never land is refused at once instead of after a reconnect; new entries get ids minted here.
 *
 * @returns One function per write, each resolving once the write is saved or queued, and whether one is under way.
 * @throws ZodError from a function given a body the API would refuse.
 */
export function useMealWrites() {
  const createEntry = useOfflineWrite<{ body: NewMealEntry }>(MEAL_WRITES.createEntry);
  const updateEntry = useOfflineWrite<{ entryId: string; body: MealEntryUpdate }>(
    MEAL_WRITES.updateEntry,
  );
  const deleteEntry = useOfflineWrite<{ entryId: string }>(MEAL_WRITES.deleteEntry);
  return {
    isPending: [createEntry, updateEntry, deleteEntry].some((write) => write.isPending),
    /**
     * Adds a meal.
     *
     * @param input - The meal, without an id (one is minted here).
     * @param label - Its free text or recipe title, for the notice if the server refuses it.
     * @returns The new meal's id, once it is saved or queued.
     */
    addEntry: async (input: Omit<NewMealEntry, "id">, label: string): Promise<string> => {
      const body = newEntryBody(input);
      await createEntry.mutateAsync({ body, label });
      return body.id;
    },
    updateEntry: (entryId: string, patch: MealEntryUpdate, label: string) =>
      updateEntry.mutateAsync({ entryId, body: entryPatchBody(patch), label }),
    deleteEntry: (entryId: string, label: string) => deleteEntry.mutateAsync({ entryId, label }),
  };
}
