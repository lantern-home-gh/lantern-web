// route.ts: DELETE /api/v1/list-syncs/:id: a list sync removed, leaving the other service's list as it was.

import { getDb, removeListSync } from "@app/core";
import { listSyncParamsSchema } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Removes the sync, repeatably (204). Admins only (403 otherwise). Side effects: as removeListSync. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: listSyncParamsSchema,
  handler: async ({ principal, params }) => {
    await removeListSync(getDb(), principal, params.id);
    return noContent();
  },
});
