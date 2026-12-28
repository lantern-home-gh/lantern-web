// route.ts: POST /api/v1/list-syncs/:id/sync: Sync now, bringing a list sync's run forward to the worker's next minute.

import { getDb, syncListSyncNow } from "@app/core";
import { listSyncParamsSchema } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Sync now: 202 with the sync, syncing; the worker runs it within a minute. Admins only (403 otherwise); 404 for a
 * sync that doesn't exist; 409 `list_deleted` for a deleted list's sync, which never runs again. Side effects: as
 * syncListSyncNow.
 */
export const POST = defineRoute<undefined, undefined, Params>({
  method: "POST",
  auth: "required",
  params: listSyncParamsSchema,
  handler: async ({ principal, params }) =>
    json({ sync: await syncListSyncNow(getDb(), principal, params.id) }, 202),
});
