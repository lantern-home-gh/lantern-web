// route.ts: PATCH and DELETE /api/v1/products/:id: renaming, recategorizing, or changing the store of a product, and
// deleting one.

import { deleteProduct, getDb, updateProduct } from "@app/core";
import {
  productParamsSchema,
  productUpdateSchema,
  type Product,
  type ProductUpdate,
} from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Renames, recategorizes, or changes the store of a product and answers 200 with it; its old names keep finding it,
 * and a new store, or none, moves its unchecked items with it. For adults and admins, or a display with an adult's PIN
 * (403, or `pin_required` on a display); 404 for an unknown product; 409 `product_exists` for a name that is another
 * product's; 422 `invalid_name` for a name with no letters or digits, or `unknown_store` for a store that isn't live.
 */
export const PATCH = defineRoute<ProductUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: productParamsSchema,
  body: productUpdateSchema,
  handler: ({ principal, params, body }): Promise<Product> =>
    updateProduct(getDb(), principal, params.id, body),
});

/**
 * Deletes a product and answers 204: its items keep their text. For adults and admins, or a display with an adult's
 * PIN (403, or `pin_required` on a display); 404 for an unknown or deleted product.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: productParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteProduct(getDb(), principal, params.id);
    return noContent();
  },
});
