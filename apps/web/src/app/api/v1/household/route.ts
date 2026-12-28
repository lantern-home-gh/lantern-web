// route.ts: GET /api/v1/household: the settings every client formats dates and times with (time zone, week start,
// 12 or 24 hours), for signed-in members and displays.

import { NotFoundError, authorize, getDb, getHousehold } from "@app/core";
import type { Household } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The household. Every signed-in member and every display may; 404 before setup (which the proxy prevents). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: async ({ principal }): Promise<Household> => {
    authorize(principal, "household.read");
    const household = await getHousehold(getDb());
    if (household === null) throw new NotFoundError("Lantern isn't set up yet.");
    return household;
  },
});
