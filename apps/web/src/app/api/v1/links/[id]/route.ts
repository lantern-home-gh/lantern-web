// route.ts: DELETE /api/v1/links/:id: ending a link, and telling the other household with a signed request.

import { getDb, removeLink } from "@app/core";
import { linkParamsSchema } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Ends the link, repeatably (204). Admins only (403 otherwise). Network calls and side effects: as removeLink. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: linkParamsSchema,
  handler: async ({ principal, params }) => {
    await removeLink(getDb(), principal, params.id);
    return noContent();
  },
});
