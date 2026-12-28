// route.ts: GET and POST /api/v1/list-syncs: every list sync, never its token, and adding one.

import { createListSync, getDb, listListSyncs } from "@app/core";
import { listSyncCreateSchema, type ListSyncCreate, type ListSyncView } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** Every sync, the oldest first. Admins only (403 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: async ({ principal }): Promise<{ syncs: ListSyncView[] }> => ({
    syncs: await listListSyncs(getDb(), principal),
  }),
});

/**
 * Tests the connection and adds the sync, due at once. Admins only (403 otherwise); 404 for a list that doesn't exist;
 * 422 with the service's code when the test fails, or `sync_not_found` for a remote list it lacks; 409 `sync_exists`
 * for a remote list another sync mirrors into. Network calls and side effects: as createListSync.
 */
export const POST = defineRoute<ListSyncCreate>({
  method: "POST",
  auth: "required",
  body: listSyncCreateSchema,
  handler: async ({ principal, body }): Promise<{ sync: ListSyncView }> => ({
    sync: await createListSync(getDb(), principal, body),
  }),
});
