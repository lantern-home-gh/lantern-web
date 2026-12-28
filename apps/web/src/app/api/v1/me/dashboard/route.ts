// route.ts: GET, PUT, and DELETE /api/v1/me/dashboard: the layout of Home's cards the caller sees, with its scale, a
// member keeping their own, and going back to the household's.

import { getDashboard, getDb, resetDashboard, saveDashboard } from "@app/core";
import { dashboardUpdateSchema, type Dashboard, type DashboardUpdate } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The caller's layout, each card placed on the grid, and its scale: a member's own, a display's own, or the household's
 * for a member or a display without one. 401 without credentials, 403 for a login without a member.
 */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<Dashboard> => getDashboard(getDb(), principal),
});

/**
 * Keeps the signed-in member's layout and answers with it, complete and placed; a body without a scale keeps the stored
 * one. 403 for a display; 400 for a card listed twice or one Lantern doesn't have, a place off the grid, or a scale
 * outside 75 to 150 in steps of 5.
 */
export const PUT = defineRoute<DashboardUpdate>({
  method: "PUT",
  auth: "required",
  body: dashboardUpdateSchema,
  handler: ({ principal, body }): Promise<Dashboard> => saveDashboard(getDb(), principal, body),
});

/** Drops the signed-in member's layout and answers with the household's. 403 for a display. */
export const DELETE = defineRoute({
  method: "DELETE",
  auth: "required",
  handler: ({ principal }): Promise<Dashboard> => resetDashboard(getDb(), principal),
});
