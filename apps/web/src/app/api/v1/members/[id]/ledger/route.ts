// route.ts: GET /api/v1/members/:id/ledger: a page of a member's points entries, newest first.

import { getDb, ledgerOf } from "@app/core";
import {
  ledgerQuerySchema,
  memberParamsSchema,
  type LedgerQuery,
  type LedgerResponse,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The entries before `?before=` (the newest without), `?limit=` at a time, up to 100. Anyone in the household, and a
 * display; 404 for an unknown member.
 */
export const GET = defineRoute<undefined, LedgerQuery, { id: string }>({
  method: "GET",
  auth: "required",
  params: memberParamsSchema,
  query: ledgerQuerySchema,
  handler: ({ principal, params, query }): Promise<LedgerResponse> =>
    ledgerOf(getDb(), principal, params.id, query),
});
