// route.ts: GET /api/v1/members/:id/balance: a member's points balance, the sum of their ledger.

import { balanceOf, getDb } from "@app/core";
import { memberParamsSchema, type Balance } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The balance, which may be below zero. Anyone in the household, and a display; 404 for an unknown member. */
export const GET = defineRoute<undefined, undefined, { id: string }>({
  method: "GET",
  auth: "required",
  params: memberParamsSchema,
  handler: ({ principal, params }): Promise<Balance> => balanceOf(getDb(), principal, params.id),
});
