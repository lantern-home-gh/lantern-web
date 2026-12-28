// route.ts: POST /api/v1/products/:id/merge: merging a product into another, which is kept.

import { getDb, mergeProducts } from "@app/core";
import {
  productMergeSchema,
  productParamsSchema,
  type Product,
  type ProductMerge,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Merges `:id` into the product the body names and answers 200 with the kept one: `:id`'s items and names move to
 * it. For adults and admins, or a display with an adult's PIN (403, or `pin_required` on a display); 404 for an
 * unknown product; 422 `same_product` for a product into itself.
 */
export const POST = defineRoute<ProductMerge, undefined, Params>({
  method: "POST",
  auth: "required",
  params: productParamsSchema,
  body: productMergeSchema,
  handler: ({ principal, params, body }): Promise<Product> =>
    mergeProducts(getDb(), principal, params.id, body.into),
});
