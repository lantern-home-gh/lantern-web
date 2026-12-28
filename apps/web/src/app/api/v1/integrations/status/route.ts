// route.ts: GET /api/v1/integrations/status: every connected service, its last sync, and any error.

import { getDb, getIntegrationsStatus } from "@app/core";
import type { IntegrationsStatus } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The status. Admins only (403 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<IntegrationsStatus> =>
    getIntegrationsStatus(getDb(), principal),
});
