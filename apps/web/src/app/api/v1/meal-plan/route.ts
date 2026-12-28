// route.ts: GET /api/v1/meal-plan?week=: the household's week containing a day, and its meals.

import { getDb, getMealWeek } from "@app/core";
import { mealWeekQuerySchema, type MealWeek } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Query {
  week: import("@app/shared").Temporal.PlainDate;
}

/**
 * The week (cut by the household's week start) with its entries in shown slots. Every signed-in member and every
 * display; 401 otherwise; 400 for a `week` that isn't a date.
 */
export const GET = defineRoute<undefined, Query>({
  method: "GET",
  auth: "required",
  query: mealWeekQuerySchema,
  handler: ({ principal, query }): Promise<MealWeek> => getMealWeek(getDb(), principal, query.week),
});
