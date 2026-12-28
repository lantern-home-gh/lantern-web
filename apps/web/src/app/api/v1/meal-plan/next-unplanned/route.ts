// route.ts: GET /api/v1/meal-plan/next-unplanned: the first day of the next week still to plan.

import { getDb, nextUnplannedWeek } from "@app/core";
import { nowInstant, type NextUnplannedWeek } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The first week after the household's current one with no meal in a shown slot, for Meals' Plan ahead (MEAL-9). Every
 * signed-in member and every display; 403 for the contributor, who doesn't read the meal plan; 401 otherwise.
 */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: async ({ principal }): Promise<NextUnplannedWeek> => ({
    week: await nextUnplannedWeek(getDb(), principal, nowInstant()),
  }),
});
