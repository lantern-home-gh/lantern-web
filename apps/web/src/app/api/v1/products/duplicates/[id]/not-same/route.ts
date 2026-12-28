// route.ts: POST /api/v1/products/duplicates/:id/not-same: keeping a pair the AI found close apart for good.

import { decideDuplicatePair, getDb } from "@app/core";
import { productParamsSchema } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Marks the pair `:id` not the same, so the AI never offers or merges it again, and answers 204. For adults and
 * admins, or a display with an adult's PIN (403); 404 for a pair not waiting. Side effects: as decideDuplicatePair.
 */
export const POST = defineRoute<undefined, undefined, Params>({
  method: "POST",
  auth: "required",
  params: productParamsSchema,
  handler: async ({ principal, params }) => {
    await decideDuplicatePair(getDb(), principal, params.id, "not_same");
    return noContent();
  },
});
