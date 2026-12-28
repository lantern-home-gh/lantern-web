// stores.ts: the wire contract of /api/v1/stores: the household's stores, each with its layout, the order its
// categories are walked in and an aisle label for each, and adding, changing, and deleting one.

import * as z from "zod";
import { AISLES, aisleSchema } from "./lists";

/** A category's place in a store: its aisle label there ("Aisle 12"), or none. */
export const storeAisleSchema = z.object({
  category: aisleSchema,
  aisleLabel: z.string().nullable(),
});

export type StoreAisle = z.infer<typeof storeAisleSchema>;

/** A store, with every category in the order the store is walked. */
export const storeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  sortOrder: z.number().int(),
  layout: z.array(storeAisleSchema),
});

export type Store = z.infer<typeof storeSchema>;

/** Response of GET /stores: the live stores, in the household's order. */
export const storesResponseSchema = z.array(storeSchema);

/** A store's name. */
const storeNameSchema = z.string().trim().min(1).max(100);

/**
 * A layout as written: categories in the order the store is walked, each at most once, with an aisle label (blank for
 * none). Categories left out follow in the default order, unlabelled.
 */
export const storeLayoutSchema = z
  .array(
    z.object({
      category: aisleSchema,
      aisleLabel: z.string().trim().max(40).nullable(),
    }),
  )
  .max(AISLES.length)
  .refine((layout) => new Set(layout.map((entry) => entry.category)).size === layout.length, {
    message: "Each category goes in a layout once.",
  });

export type StoreLayout = z.infer<typeof storeLayoutSchema>;

/** Body of POST /stores: a name, and an optional client-chosen id (UUIDv7) and layout (the default order without). */
export const newStoreSchema = z.object({
  id: z.uuid().optional(),
  name: storeNameSchema,
  layout: storeLayoutSchema.optional(),
});

export type NewStore = z.infer<typeof newStoreSchema>;

/** Body of PATCH /stores/:id: a new name, a new layout (replacing the whole of it), or both. */
export const storeUpdateSchema = z
  .object({ name: storeNameSchema.optional(), layout: storeLayoutSchema.optional() })
  .refine((patch) => patch.name !== undefined || patch.layout !== undefined, {
    message: "Change the name, the layout, or both.",
  });

export type StoreUpdate = z.infer<typeof storeUpdateSchema>;

/** Path parameters of /stores/:id. */
export const storeParamsSchema = z.object({ id: z.uuid() });
