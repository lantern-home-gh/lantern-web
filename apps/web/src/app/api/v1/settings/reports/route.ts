// route.ts: PUT /api/v1/settings/reports: an admin's answer to Send usage and error reports, from the one-time notice
// or Settings → Household.

import { getDb, setReports } from "@app/core";
import { reportsSettingSchema, type Household, type ReportsSetting } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Stores the choice and when it was made, answering the household as it now is. Admins only (403 otherwise); 403
 * `not_in_plan` for turning reports off on the free plan. Side effects: as setReports (a household notice, audited).
 */
export const PUT = defineRoute<ReportsSetting>({
  method: "PUT",
  auth: "required",
  body: reportsSettingSchema,
  handler: ({ principal, body }): Promise<Household> => setReports(getDb(), principal, body.on),
});
