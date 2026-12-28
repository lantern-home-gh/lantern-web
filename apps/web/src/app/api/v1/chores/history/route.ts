// route.ts: GET /api/v1/chores/history?start&end: each member's chores over up to 31 days, for the History page.

import { choreHistory, getDb } from "@app/core";
import { choreHistoryQuerySchema, type ChoreHistory, type ChoreHistoryQuery } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Answers the span's history: due and done by day, anyone's done, the missed, and the points. Every member and every
 * display may read it; 422 `invalid_range` for a span that ends before it starts or runs past 31 days.
 */
export const GET = defineRoute<undefined, ChoreHistoryQuery>({
  method: "GET",
  auth: "required",
  query: choreHistoryQuerySchema,
  handler: ({ principal, query }): Promise<ChoreHistory> =>
    choreHistory(getDb(), principal, query.start, query.end),
});
