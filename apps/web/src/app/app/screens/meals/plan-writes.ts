// plan-writes.ts: the planner's writes: last week's meals repeated into the week on screen, the week saved as a
// template, a template applied to it, renamed, or deleted, and meals added to a grocery list.

// Online only, each with an Idempotency-Key.
"use client";

import {
  apiFetch,
  copyResultSchema,
  mealTemplateSchema,
  toGroceryResultSchema,
  type Temporal,
  type ToGrocery,
} from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Last week's meals, added beside this week's; ones already there, or whose slot or recipe has gone, are skipped.
 *
 * Side effects: POST /meal-plan/repeat; the weeks refetch.
 *
 * @returns The mutation; its input is any day of the week to fill, and its result what was added and skipped.
 */
export function useRepeatLastWeek() {
  return useApiMutation(
    (input: { week: Temporal.PlainDate }, headers) =>
      apiFetch(copyResultSchema, "/meal-plan/repeat", {
        method: "POST",
        body: { week: input.week.toString() },
        headers,
      }),
    ["meal_entry"],
  );
}

/**
 * The week's meals, kept as a named template.
 *
 * Side effects: POST /meal-templates; the templates refetch.
 *
 * @returns The mutation; its input is the name and any day of the week to keep.
 */
export function useSaveTemplate() {
  return useApiMutation(
    (input: { name: string; week: Temporal.PlainDate }, headers) =>
      apiFetch(mealTemplateSchema, "/meal-templates", {
        method: "POST",
        body: { name: input.name, fromWeek: input.week.toString() },
        headers,
      }),
    ["meal_template"],
  );
}

/**
 * A template's meals, added to the week beside what is there, skipping duplicates and anything gone or hidden since.
 *
 * Side effects: POST /meal-templates/:id/apply; the weeks refetch.
 *
 * @returns The mutation; its input is the template and any day of the week to fill.
 */
export function useApplyTemplate() {
  return useApiMutation(
    (input: { id: string; week: Temporal.PlainDate }, headers) =>
      apiFetch(copyResultSchema, `/meal-templates/${input.id}/apply`, {
        method: "POST",
        body: { week: input.week.toString() },
        headers,
      }),
    ["meal_entry"],
  );
}

/**
 * A template, renamed.
 *
 * Side effects: PATCH /meal-templates/:id; the templates refetch.
 *
 * @returns The mutation; its input is the template and its new name.
 */
export function useRenameTemplate() {
  return useApiMutation(
    (input: { id: string; name: string }, headers) =>
      apiFetch(mealTemplateSchema, `/meal-templates/${input.id}`, {
        method: "PATCH",
        body: { name: input.name },
        headers,
      }),
    ["meal_template"],
  );
}

/**
 * A template, deleted; weeks already planned from it stay as they are.
 *
 * Side effects: DELETE /meal-templates/:id; the templates refetch.
 *
 * @returns The mutation; its input is the template.
 */
export function useDeleteTemplate() {
  return useApiMutation(
    (input: { id: string }, headers) =>
      apiFetch(z.undefined(), `/meal-templates/${input.id}`, { method: "DELETE", headers }),
    ["meal_template"],
  );
}

/**
 * A recipe's, a day's, or a week's ingredients, added to a grocery list: merged into its unchecked items, each item
 * remembering its recipes, less the lines left out.
 *
 * Side effects: POST /meal-plan/to-grocery; the lists refetch.
 *
 * @returns The mutation; its input is the list (the default Grocery list when absent), the source, and the lines left
 *   out, and its result how many items were new and how many grew.
 */
export function useAddToGrocery() {
  return useApiMutation(
    (input: ToGrocery, headers) =>
      apiFetch(toGroceryResultSchema, "/meal-plan/to-grocery", {
        method: "POST",
        body: input,
        headers,
      }),
    ["list_item", "list"],
  );
}
