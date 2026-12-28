// route.ts: POST /api/v1/meal-suggestions/ideas: a handful of meal ideas from the household's AI provider.

import { getDb, suggestMealIdeas } from "@app/core";
import type { MealIdeasResponse } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Up to five meal ideas, from the recipe box and the household's preferences. Adults and admins (403 otherwise); 409
 * `ai_off` with the provider at None, or `too_many_ideas` past ten an hour; 502 with the provider's code when it fails.
 * Network calls: as suggestMealIdeas.
 */
export const POST = defineRoute({
  method: "POST",
  plan: "ai",
  auth: "required",
  handler: ({ principal }): Promise<MealIdeasResponse> => suggestMealIdeas(getDb(), principal),
});
