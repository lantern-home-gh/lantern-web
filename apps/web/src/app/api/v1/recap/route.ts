// route.ts: GET /api/v1/recap: a week's recap for each member who does chores.

import { getDb, weeklyRecap } from "@app/core";
import { recapQuerySchema, type Recap, type RecapQuery } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The week `?week=` is in (this week without it), cut by the household's week start: each member's stars earned and
 * spent, chores done of due, routines finished, and habits' streaks. Every member but the contributor, and every
 * display; 400 for a day that isn't one.
 */
export const GET = defineRoute<undefined, RecapQuery>({
  method: "GET",
  auth: "required",
  query: recapQuerySchema,
  handler: ({ principal, query }): Promise<Recap> => weeklyRecap(getDb(), principal, query.week),
});
