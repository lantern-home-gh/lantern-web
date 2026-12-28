// route.ts: POST /api/v1/products/duplicates/:id/merge: merging a pair the AI found close into the product
// the body names.

import { decideDuplicatePair, getDb } from "@app/core";
import { productMergeSchema, productParamsSchema, type ProductMerge } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Merges the pair `:id` into its product the body names, as an adult's merge is, and answers 204. For adults and
 * admins, or a display with an adult's PIN (403); 404 for a pair not waiting; 422 `not_in_pair` for another product.
 * Side effects: as decideDuplicatePair.
 */
export const POST = defineRoute<ProductMerge, undefined, Params>({
  method: "POST",
  auth: "required",
  params: productParamsSchema,
  body: productMergeSchema,
  handler: async ({ principal, params, body }) => {
    await decideDuplicatePair(getDb(), principal, params.id, { into: body.into });
    return noContent();
  },
});
