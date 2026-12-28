// recipe-writes.ts: the recipe box's writes from its screens: a recipe made, imported from a link, or changed, a
// favourite on or off, deleting a recipe, Made it, added and removed, and a report of an import that went wrong.

// Online only, like every recipe write (docs/decisions/246-offline-meals.md), each with an Idempotency-Key.
"use client";

import {
  apiFetch,
  recipeCookSchema,
  recipeImportResultSchema,
  recipeSchema,
  type ImportReportRequest,
  type NewRecipe,
  type Recipe,
  type RecipeSummary,
  type RecipeUpdate,
  type Temporal,
} from "@app/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import * as z from "zod";
import { apiMutationOptions, useApiMutation } from "@/lib/api-mutation";
import { createOnce } from "@/lib/create-once";
import { queryKeys } from "@/lib/query-keys";
import { markedRecipe, markedRecipes, type RecipeMark } from "./recipe-marks";

/**
 * A new recipe, typed in by hand, with the id the editor chose for it once, so a retried save can't make two: an id
 * the server already has counts as saved (`createOnce`).
 *
 * Side effects: POST /recipes; the recipe queries refetch.
 *
 * @returns The mutation; its input is the recipe's body (`newRecipeBody` in editor.ts), and it answers the recipe, or
 *   null when an earlier try had made it.
 */
export function useCreateRecipe() {
  return useApiMutation(
    (body: NewRecipe, headers) =>
      createOnce(apiFetch(recipeSchema, "/recipes", { method: "POST", body, headers })),
    ["recipe"],
  );
}

/**
 * A recipe imported from a link: fetched, read, and saved by the server, or found already in the box, or a page
 * without recipe data (see `RecipeImportResult`). Synchronous, within about 20 seconds.
 *
 * Side effects: POST /recipes/import-url, which fetches the page and its photo; the recipe queries refetch.
 *
 * @returns The mutation; its input is the link as pasted.
 */
export function useImportRecipe() {
  return useApiMutation(
    (input: { url: string }, headers) =>
      apiFetch(recipeImportResultSchema, "/recipes/import-url", {
        method: "POST",
        body: input,
        headers,
      }),
    ["recipe"],
  );
}

/**
 * Sends a report of an import that went wrong to Lantern Home's intake, through this server (`POST
 * /recipes/import-reports`, FB-5). It changes nothing here, so no query is refreshed.
 *
 * @returns The mutation; its input is the report.
 */
export function useSendImportReport() {
  return useApiMutation(
    (input: ImportReportRequest, headers) =>
      apiFetch(z.undefined(), "/recipes/import-reports", { method: "POST", body: input, headers }),
    [],
  );
}

/**
 * Reads a social post's caption into a recipe with AI (`POST /recipes/import-url/ai`, AI-6), saved straight away. It can
 * take a minute or two with a model on the household's own server.
 *
 * @returns The mutation; its input is the post's link.
 */
export function useReadWithAi() {
  return useApiMutation(
    (input: { url: string }, headers) =>
      apiFetch(recipeImportResultSchema, "/recipes/import-url/ai", {
        method: "POST",
        body: input,
        headers,
      }),
    ["recipe"],
  );
}

/**
 * A rating or favourite, shown on the recipe and in the box the moment it's pressed (#1794): the write and the refetch
 * of every recipe query after it took seconds on a slow link, and the stars waited for both. The caches are set at
 * once and put back if the write fails, with a toast saying so.
 *
 * NOTE: the marks are one series (`serial`), sent one at a time in the order pressed, and only the last waiting one
 * refreshes: a refetch landing between two quick presses would otherwise show the first press's answer over the
 * second's.
 *
 * Side effects: PATCH /recipes/:id for a favourite, PUT or DELETE /recipes/:id/rating for a rating; the recipe caches
 * set at once, then refetched; a toast if it fails.
 *
 * @returns The mutation; its input is the recipe and the mark.
 */
function useMarkRecipe() {
  const client = useQueryClient();
  const t = useTranslations("app.recipes");
  const options = apiMutationOptions(
    client,
    (input: { id: string; mark: RecipeMark }, headers) => {
      const { rating, favorite } = input.mark;
      // A rating is the signed-in member's own (MEAL-3, #1804): set or cleared through its own route.
      if (rating !== undefined) {
        return apiFetch(recipeSchema, `/recipes/${input.id}/rating`, {
          method: rating.stars === null ? "DELETE" : "PUT",
          ...(rating.stars === null ? {} : { body: { stars: rating.stars } }),
          headers,
        });
      }
      return apiFetch(recipeSchema, `/recipes/${input.id}`, {
        method: "PATCH",
        body: { favorite },
        headers,
      });
    },
    ["recipe"],
    { serial: "recipe-marks" },
  );
  return useMutation({
    ...options,
    onMutate: async ({ id, mark }) => {
      // A refetch under way could land after the change and put the old mark back.
      await client.cancelQueries({ queryKey: queryKeys.recipes.all });
      const detail = client.getQueryData<Recipe>(queryKeys.recipes.detail(id));
      const list = client.getQueryData<RecipeSummary[]>(queryKeys.recipes.list);
      const marked = detail === undefined ? undefined : markedRecipe(detail, mark);
      if (marked !== undefined) client.setQueryData(queryKeys.recipes.detail(id), marked);
      if (list !== undefined) {
        // The box takes the recipe's own average where it's cached, worked out from every member's row.
        client.setQueryData(
          queryKeys.recipes.list,
          markedRecipes(list, id, mark, marked?.ratingSummary),
        );
      }
      return { detail, list };
    },
    onError: (_error, { id }, saved) => {
      if (saved?.detail !== undefined) {
        client.setQueryData(queryKeys.recipes.detail(id), saved.detail);
      }
      if (saved?.list !== undefined) client.setQueryData(queryKeys.recipes.list, saved.list);
      toast.error(t("markFailed"));
    },
  });
}

/**
 * A recipe's favourite, set, shown at once (`useMarkRecipe`).
 *
 * Side effects: PATCH /recipes/:id; the recipe caches set at once, then refetched.
 *
 * @returns The mutation; its input is the recipe and the favourite wanted.
 */
export function useSetFavorite() {
  const mark = useMarkRecipe();
  return {
    ...mark,
    mutate: (input: { id: string; favorite: boolean }) => {
      mark.mutate({ id: input.id, mark: { favorite: input.favorite } });
    },
  };
}

/**
 * The signed-in member's own rating of a recipe, set (1 to 5) or cleared (null), shown at once (`useMarkRecipe`): their
 * stars, their row, the household's average, and its count, in the recipe and the box.
 *
 * Side effects: PUT or DELETE /recipes/:id/rating; the recipe caches set at once, then refetched.
 *
 * @returns The mutation; its input is the recipe, the member rating (the signed-in one), and the stars.
 */
export function useRateRecipe() {
  const mark = useMarkRecipe();
  return {
    ...mark,
    mutate: (input: { id: string; memberId: string; stars: number | null }) => {
      mark.mutate({
        id: input.id,
        mark: { rating: { memberId: input.memberId, stars: input.stars } },
      });
    },
  };
}

/**
 * A recipe, changed: only the fields sent, such as its notes or the editor's changes; its rating is `useRateRecipe`'s.
 *
 * Side effects: PATCH /recipes/:id; the recipe queries refetch.
 *
 * @returns The mutation; its input is the recipe and the change.
 */
export function useUpdateRecipe() {
  return useApiMutation(
    (input: { id: string; patch: RecipeUpdate }, headers) =>
      apiFetch(recipeSchema, `/recipes/${input.id}`, {
        method: "PATCH",
        body: input.patch,
        headers,
      }),
    ["recipe"],
  );
}

/**
 * A recipe, deleted. Soft: planned meals keep it, shown as deleted; only its photo is purged after 30 days
 * (docs/decisions/258-purge.md).
 *
 * Side effects: DELETE /recipes/:id; the recipe and meal-plan queries refetch, since planned meals show it deleted.
 *
 * @returns The mutation; its input is the recipe.
 */
export function useDeleteRecipe() {
  return useApiMutation(
    (input: { id: string }, headers) =>
      apiFetch(z.undefined(), `/recipes/${input.id}`, { method: "DELETE", headers }),
    ["recipe", "meal_entry"],
  );
}

/**
 * Records that a recipe was made: Made it, on a day (today unless changed) with an optional note.
 *
 * Side effects: POST /recipes/:id/cooks; the recipe queries refetch, so last made and the log follow.
 *
 * @returns The mutation; its input is the recipe, the day, and the note (null for none).
 */
export function useAddCook() {
  return useApiMutation(
    (input: { id: string; date: Temporal.PlainDate; note: string | null }, headers) =>
      apiFetch(recipeCookSchema, `/recipes/${input.id}/cooks`, {
        method: "POST",
        body: { date: input.date.toString(), note: input.note },
        headers,
      }),
    ["recipe"],
  );
}

/**
 * Removes a Made it recorded by mistake; the meal plan's past days still count.
 *
 * Side effects: DELETE /recipes/:id/cooks/:cookId; the recipe queries refetch.
 *
 * @returns The mutation; its input is the recipe and the entry.
 */
export function useRemoveCook() {
  return useApiMutation(
    (input: { id: string; cookId: string }, headers) =>
      apiFetch(z.undefined(), `/recipes/${input.id}/cooks/${input.cookId}`, {
        method: "DELETE",
        headers,
      }),
    ["recipe"],
  );
}
