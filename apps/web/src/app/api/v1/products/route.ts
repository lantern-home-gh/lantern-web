// route.ts: GET /api/v1/products: the household's products, with their categories and last bought.

import { getDb, listProducts } from "@app/core";
import type { Product } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The household's live products, by name. Every signed-in member and every display may (401 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<Product[]> => listProducts(getDb(), principal),
});
