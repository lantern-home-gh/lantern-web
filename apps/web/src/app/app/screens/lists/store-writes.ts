// store-writes.ts: the writes the Stores page makes through /api/v1/stores: adding a store, renaming or laying one out,
// and deleting one. Online only: a layout changes how every list shown for the store reads.
"use client";

import { apiFetch, storeSchema, type NewStore, type StoreUpdate } from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Adds a store after the others, walked in the default order (`POST /stores`).
 *
 * @returns The mutation; its input is the body.
 */
export function useCreateStore() {
  return useApiMutation(
    (body: NewStore, headers) =>
      apiFetch(storeSchema, "/stores", { method: "POST", body, headers }),
    ["store"],
  );
}

/**
 * Renames a store or replaces its layout (`PATCH /stores/:id`).
 *
 * @returns The mutation; its input is the store and the change.
 */
export function useUpdateStore() {
  return useApiMutation(
    (input: { id: string; body: StoreUpdate }, headers) =>
      apiFetch(storeSchema, `/stores/${input.id}`, { method: "PATCH", body: input.body, headers }),
    ["store"],
  );
}

/**
 * Deletes a store (`DELETE /stores/:id`): its items are for any store from then on.
 *
 * @returns The mutation; its input is the store's id.
 */
export function useDeleteStore() {
  return useApiMutation(
    (input: { id: string }, headers) =>
      apiFetch(z.undefined(), `/stores/${input.id}`, { method: "DELETE", headers }),
    ["store", "list"],
  );
}
