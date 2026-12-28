// ideas-writes.ts: asking the household's AI provider for meal ideas, from the meal editor. Online only; it writes
// nothing, so it refreshes nothing.
"use client";

import { apiFetch, mealIdeasResponseSchema } from "@app/shared";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Asks for meal ideas (`POST /meal-suggestions/ideas`).
 *
 * @returns The mutation; its input is empty, and it answers up to five ideas.
 */
export function useMealIdeas() {
  return useApiMutation(
    (_input: object, headers) =>
      apiFetch(mealIdeasResponseSchema, "/meal-suggestions/ideas", { method: "POST", headers }),
    [],
  );
}
