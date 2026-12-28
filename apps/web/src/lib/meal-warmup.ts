// meal-warmup.ts: the meal data a screen keeps fetched for when the server is gone: this week and next, the slots, the
// recipe box's summaries, and this week's recipes in full, so the planner and cook mode work offline.

// A display also keeps this week's photos (docs/decisions/246-offline-meals.md).
"use client";

import { useQueries } from "@tanstack/react-query";
import { apiFetch, recipeSchema, type Household } from "@app/shared";
import { useEffect } from "react";
import { warmMedia } from "./media-cache";
import { useThisMealWeek } from "./meal-week";
import { useMealSlots, useMealWeek, useRecipes } from "./queries";
import { queryKeys } from "./query-keys";

/**
 * Keeps the week's meal data fetched.
 *
 * @param household - The household, for its zone and week start; nothing is fetched until it is known.
 * @param options - Whether to keep this week's photos (displays), and whether to fetch at all.
 * @param options.thumbnails - Fetch this week's recipe photos into the service worker's cache.
 * @param options.enabled - False for a principal that doesn't plan meals.
 *
 * Side effects: the queries, kept in the offline cache; photo requests on a display.
 */
export function useMealWarmup(
  household: Household | undefined,
  options: { readonly thumbnails: boolean; readonly enabled?: boolean },
): void {
  const enabled = household !== undefined && options.enabled !== false;
  const { start, week } = useThisMealWeek(
    household?.timezone ?? "UTC",
    household?.weekStart ?? 0,
    enabled,
  );
  useMealWeek(start.add({ days: 7 }), enabled);
  useMealSlots(enabled);
  useRecipes(enabled);
  const entries = week.data?.entries ?? [];
  const recipeIds = [
    ...new Set(
      entries.flatMap((entry) =>
        entry.recipe === null || entry.recipe.deleted ? [] : [entry.recipe.id],
      ),
    ),
  ];
  // Cook mode reads a recipe in full; this week's are kept so it opens offline.
  useQueries({
    queries: recipeIds.map((id) => ({
      queryKey: queryKeys.recipes.detail(id),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiFetch(recipeSchema, `/recipes/${id}`, { signal }),
      enabled,
    })),
  });
  const thumbnails = options.thumbnails
    ? [
        ...new Set(
          entries.flatMap((entry) =>
            entry.recipe?.photo === undefined || entry.recipe.photo === null
              ? []
              : [entry.recipe.photo.thumbUrl],
          ),
        ),
      ]
    : [];
  const thumbnailKey = thumbnails.join(" ");
  useEffect(() => {
    for (const url of thumbnailKey === "" ? [] : thumbnailKey.split(" ")) warmMedia(url);
  }, [thumbnailKey]);
}
