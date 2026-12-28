// route.ts: DELETE /api/v1/recipes/:id/cooks/:cookId: removing a Made it recorded by mistake.

import { getDb, removeRecipeCook } from "@app/core";
import { recipeCookParamsSchema } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
  cookId: string;
}

/**
 * Removes the entry and answers 204; the meal plan's past days still count. For whoever may delete records (403
 * otherwise); 404 for an entry that isn't this recipe's.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: recipeCookParamsSchema,
  handler: async ({ principal, params }) => {
    await removeRecipeCook(getDb(), principal, params.id, params.cookId);
    return new Response(null, { status: 204 });
  },
});
