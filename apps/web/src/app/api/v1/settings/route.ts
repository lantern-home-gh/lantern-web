// route.ts: GET and PUT /api/v1/settings: the household's settings for admins to read and replace. Every other client
// reads the household through GET /household.

import {
  NotFoundError,
  authorize,
  getDb,
  getHousehold,
  queueLinkPreviews,
  updateHousehold,
} from "@app/core";
import { householdUpdateSchema, type Household, type HouseholdUpdate } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: async ({ principal }): Promise<Household> => {
    authorize(principal, "settings.manage");
    const household = await getHousehold(getDb());
    if (household === null) throw new NotFoundError("Lantern isn't set up yet.");
    return household;
  },
});

export const PUT = defineRoute<HouseholdUpdate>({
  method: "PUT",
  auth: "required",
  body: householdUpdateSchema,
  handler: async ({ principal, body }) => {
    const household = await updateHousehold(getDb(), principal, body);
    // LST-13: turned on, previews are fetched for the links already in comments, now rather than within a minute.
    if (body.settings.linkPreviews === true) await queueLinkPreviews(getDb());
    return household;
  },
});
