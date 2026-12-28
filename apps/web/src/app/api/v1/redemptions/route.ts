// route.ts: GET /api/v1/redemptions: the household's reward requests, newest first.

import { getDb, listRedemptions } from "@app/core";
import { redemptionsQuerySchema, type Redemption, type RedemptionsQuery } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** Up to 100 requests, newest first, only those with `?status=` when it's given. Every member but the contributor. */
export const GET = defineRoute<undefined, RedemptionsQuery>({
  method: "GET",
  auth: "required",
  query: redemptionsQuerySchema,
  handler: ({ principal, query }): Promise<Redemption[]> =>
    listRedemptions(getDb(), principal, query.status),
});
