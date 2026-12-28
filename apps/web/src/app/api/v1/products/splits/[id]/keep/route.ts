// route.ts: POST /api/v1/products/splits/:id/keep: keeping a name that may be several things whole, for good.

import { decideProductSplit, getDb } from "@app/core";
import { productParamsSchema } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Keeps the name `:id` whole, so it's never offered or split again, and answers 204. For adults and admins, or a
 * display with an adult's PIN (403); 404 for a name not waiting. Side effects: as decideProductSplit.
 */
export const POST = defineRoute<undefined, undefined, Params>({
  method: "POST",
  auth: "required",
  params: productParamsSchema,
  handler: async ({ principal, params }) => {
    await decideProductSplit(getDb(), principal, params.id, "keep");
    return noContent();
  },
});
