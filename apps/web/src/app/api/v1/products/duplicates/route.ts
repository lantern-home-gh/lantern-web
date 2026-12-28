// route.ts: GET /api/v1/products/duplicates: the pairs of products the AI found close, waiting for an adult to
// merge them or keep them apart.

import { getDb, listDuplicatePairs } from "@app/core";
import type { ProductPair } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The pairs waiting, the newest first, each product with how many items and recipe lines name it. For anyone who
 * reads the household's records (403 for the contributor); empty with AI off, since nothing makes pairs then.
 */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<ProductPair[]> => listDuplicatePairs(getDb(), principal),
});
