// route.ts: POST /api/v1/integrations/immich/sync: Sync now, bringing the Immich sync forward to the worker's next
// minute.

import { getDb, syncImmichNow } from "@app/core";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Sync now: 202 with the connection, syncing; the worker runs the sync within a minute, after any under way. Admins
 * only (403 otherwise); 404 while Immich isn't connected. Side effects: as syncImmichNow.
 */
export const POST = defineRoute({
  method: "POST",
  plan: "photos",
  auth: "required",
  handler: async ({ principal }) =>
    json({ connection: await syncImmichNow(getDb(), principal) }, 202),
});
