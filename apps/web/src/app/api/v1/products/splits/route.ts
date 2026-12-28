// route.ts: GET /api/v1/products/splits: products whose names may be several things, waiting for an adult to split
// them into their parts or keep them whole.

import { getDb, listProductSplits } from "@app/core";
import type { ProductSplit } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The names waiting, the newest first, each with its proposed parts and how many items and recipe lines name its
 * product. For anyone who reads the household's records (403 for the contributor).
 */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<ProductSplit[]> => listProductSplits(getDb(), principal),
});
