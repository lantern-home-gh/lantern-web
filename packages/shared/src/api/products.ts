// products.ts: the wire contract of /api/v1/products: the household's products with their categories, stores, and when
// each was last bought and last used, a change of name, category, or store, and a merge into another product.

import * as z from "zod";
import { aisleSchema } from "./lists";
import { instantSchema, plainDateSchema } from "../temporal";

/**
 * A product: its name, its category (an aisle code, or none), the store it is always bought at, when an item for it
 * was last checked off, the last day a recipe naming it was made (worked out when read, as a recipe's last made is),
 * and the keys that find it (`productKey` of every name it has had or taken over), so a client can tell which product
 * holds a name.
 */
export const productSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  category: aisleSchema.nullable(),
  /**
   * The store its items are added for (LST-9), or null for any. Missing from answers stored before products had
   * stores, which read as any.
   */
  storeId: z.uuid().nullish(),
  lastBoughtAt: instantSchema.nullable(),
  lastUsedOn: plainDateSchema.nullable(),
  keys: z.array(z.string()),
});

export type Product = z.infer<typeof productSchema>;

/** Response of GET /products: the live products, by name. */
export const productsResponseSchema = z.array(productSchema);

/** A product's name, as a grocery item's text is. */
export const productNameSchema = z.string().trim().min(1).max(200);

/**
 * Body of PATCH /products/:id: a new name (which finds the product too, keeping its old names), category (null for
 * none), or store (null for any), or several. A name that is already another product's answers 409 `product_exists`,
 * and a store that isn't live 422 `unknown_store`. A new store moves the product's unchecked items with it (LST-9).
 */
export const productUpdateSchema = z
  .object({
    name: productNameSchema.optional(),
    category: aisleSchema.nullable().optional(),
    storeId: z.uuid().nullable().optional(),
  })
  .refine(
    (patch) =>
      patch.name !== undefined || patch.category !== undefined || patch.storeId !== undefined,
    { message: "Change the name, the category, the store, or several." },
  );

export type ProductUpdate = z.infer<typeof productUpdateSchema>;

/** Body of POST /products/:id/merge: the product that `:id` merges into, which is kept. */
export const productMergeSchema = z.object({ into: z.uuid() });

export type ProductMerge = z.infer<typeof productMergeSchema>;

/** Path parameters of /products/:id. */
export const productParamsSchema = z.object({ id: z.uuid() });

/** One side of a pair the AI found close (AI-7): the product, and how many live items and recipe lines name it. */
export const productPairSideSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  category: aisleSchema.nullable(),
  uses: z.number().int().nonnegative(),
});

/** A pair the AI found close, waiting for an adult to merge it or keep it apart (AI-7). */
export const productPairSchema = z.object({
  id: z.uuid(),
  products: z.tuple([productPairSideSchema, productPairSideSchema]),
});

export type ProductPair = z.infer<typeof productPairSchema>;

/** Response of GET /products/duplicates: the pairs waiting, the newest first. */
export const productPairsResponseSchema = z.array(productPairSchema);

/**
 * A product whose name may be several things (LST-12), waiting for an adult to split it into its parts or keep it
 * whole, with how many items and recipe lines name it.
 */
export const productSplitSchema = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  name: z.string(),
  category: aisleSchema.nullable(),
  parts: z.array(z.string()).min(2).max(5),
  joiner: z.enum(["and", "or"]),
  uses: z.int().nonnegative(),
});

export type ProductSplit = z.infer<typeof productSplitSchema>;

/** Response of GET /products/splits: the names waiting, the newest first. */
export const productSplitsResponseSchema = z.array(productSplitSchema);
