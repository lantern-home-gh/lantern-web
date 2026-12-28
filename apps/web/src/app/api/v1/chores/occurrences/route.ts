// route.ts: GET /api/v1/chores/occurrences: a day's chores by member and anyone's, with what was done and by whom.

import { choreDay, getDb } from "@app/core";
import { choreDayQuerySchema, type ChoreDay, type ChoreDayQuery } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The day in `?date=`, or today by the household's clock. Anyone in the household, and a display, which sees only the
 * chores shown on displays; 401 without credentials.
 */
export const GET = defineRoute<undefined, ChoreDayQuery>({
  method: "GET",
  auth: "required",
  query: choreDayQuerySchema,
  handler: ({ principal, query }): Promise<ChoreDay> => choreDay(getDb(), principal, query.date),
});
