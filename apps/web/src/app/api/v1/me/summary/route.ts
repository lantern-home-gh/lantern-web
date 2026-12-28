// route.ts: GET /api/v1/me/summary: the signed-in member's day in brief, for the mobile app's widgets.

import { getDb, memberSummary } from "@app/core";
import type { Summary } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Answers with today's agenda, the member's chores, and the grocery list. 401 without credentials; 403 for a display or
 * the contributor.
 */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: async ({ principal }): Promise<Summary> => memberSummary(getDb(), principal),
});
