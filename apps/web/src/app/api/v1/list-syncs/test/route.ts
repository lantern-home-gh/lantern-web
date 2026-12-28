// route.ts: POST /api/v1/list-syncs/test: a service's address and token tested, answered with its lists to choose from.

import { testListSyncConnection } from "@app/core";
import {
  listSyncConnectionSchema,
  type ListSyncConnection,
  type RemoteListChoice,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The service's lists. Admins only (403 otherwise); 422 with the service's code (`sync_unauthorized`,
 * `sync_unreachable`, ...) when the test fails. Network calls: as testListSyncConnection.
 */
export const POST = defineRoute<ListSyncConnection>({
  method: "POST",
  auth: "required",
  body: listSyncConnectionSchema,
  handler: async ({ principal, body }): Promise<{ lists: RemoteListChoice[] }> => ({
    lists: await testListSyncConnection(principal, body),
  }),
});
