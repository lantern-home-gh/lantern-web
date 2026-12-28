// product-writes.ts: the writes made through /api/v1/products: a rename, a new category or store, a merge, and a
// delete, from the Products page, and a store from Always buy here in a grocery item's editor.

// Online only: each one changes every item and recipe line naming the product, so none is queued, as the aisle keywords
// weren't. Each refreshes `list`, the board's key (`queryKeys.lists`), since its items show their products.
"use client";

import { apiFetch, productSchema, type ProductUpdate } from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Renames a product, recategorizes it, or gives it a store (`PATCH /products/:id`): its items on every list follow, a
 * new store taking its unchecked ones (LST-9), and its old name keeps finding it.
 *
 * @returns The mutation; its input is the product and the change.
 */
export function useUpdateProduct() {
  return useApiMutation(
    (input: { id: string; body: ProductUpdate }, headers) =>
      apiFetch(productSchema, `/products/${input.id}`, {
        method: "PATCH",
        body: input.body,
        headers,
      }),
    ["product", "list"],
  );
}

/**
 * Merges one product into another, which is kept (`POST /products/:id/merge`): items, recipe lines, and names move to
 * it.
 *
 * @returns The mutation; its input is the product merged and the one kept.
 */
export function useMergeProduct() {
  return useApiMutation(
    (input: { id: string; into: string }, headers) =>
      apiFetch(productSchema, `/products/${input.id}/merge`, {
        method: "POST",
        body: { into: input.into },
        headers,
      }),
    ["product", "list", "recipe"],
  );
}

/**
 * Deletes a product (`DELETE /products/:id`): its items and recipe lines keep their own words.
 *
 * @returns The mutation; its input is the product's id.
 */
export function useDeleteProduct() {
  return useApiMutation(
    (input: { id: string }, headers) =>
      apiFetch(z.undefined(), `/products/${input.id}`, { method: "DELETE", headers }),
    ["product", "list", "recipe"],
  );
}

/**
 * Decides a pair the AI found close (AI-7): merges it into the product chosen
 * (`POST /products/duplicates/:id/merge`), as a merge from a product's menu does, or keeps the two apart for good
 * (`POST /products/duplicates/:id/not-same`), so the AI never offers or merges them again.
 *
 * @returns The mutation; its input is the pair and the product kept, or null to keep them apart.
 */
export function useDecidePair() {
  return useApiMutation(
    (input: { id: string; into: string | null }, headers) =>
      input.into === null
        ? apiFetch(z.undefined(), `/products/duplicates/${input.id}/not-same`, {
            method: "POST",
            headers,
          })
        : apiFetch(z.undefined(), `/products/duplicates/${input.id}/merge`, {
            method: "POST",
            body: { into: input.into },
            headers,
          }),
    ["product", "list", "recipe"],
  );
}

/**
 * Decides a name that may be several things (LST-12): splits its product into the parts listed
 * (`POST /products/splits/:id/split`), its items and recipe lines moving to them, or keeps it whole for good
 * (`POST /products/splits/:id/keep`).
 *
 * @returns The mutation; its input is the name's row and the decision.
 */
export function useDecideSplit() {
  return useApiMutation(
    (input: { id: string; decision: "split" | "keep" }, headers) =>
      apiFetch(z.undefined(), `/products/splits/${input.id}/${input.decision}`, {
        method: "POST",
        headers,
      }),
    ["product", "list", "recipe"],
  );
}

/**
 * Find duplicates (AI-7): asks the worker to look over every product (`POST /products/duplicates/find`); the pairs it
 * finds close arrive through `product` notices.
 *
 * @returns The mutation; its input is empty.
 */
export function useFindDuplicates() {
  return useApiMutation(
    (_input: Record<string, never>, headers) =>
      apiFetch(z.object({ queued: z.literal(true) }), "/products/duplicates/find", {
        method: "POST",
        headers,
      }),
    [],
  );
}
