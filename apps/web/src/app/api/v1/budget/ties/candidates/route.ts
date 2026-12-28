// route.ts: GET /api/v1/budget/ties/candidates?entry=&q=&limit=: what a transaction's tie can be chosen from.

import { getDb, listTieCandidates } from "@app/core";
import {
  budgetTieCandidatesQuerySchema,
  type BudgetTieCandidatesQuery,
  type BudgetTieCandidatesResponse,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Answers with the adult's own transactions of the other kind that the tie's shape allows and that have something left
 * to give, from any month, nearest the transaction's day first, narrowed by words in the payee, ten unless told
 * (BUD-10). The adult who paid the transaction: 403 for a
 * child, the contributor, and displays; 404 for a transaction that isn't theirs; 409 `budget_off`.
 */
export const GET = defineRoute<undefined, BudgetTieCandidatesQuery>({
  method: "GET",
  plan: "budget",
  auth: "required",
  query: budgetTieCandidatesQuerySchema,
  handler: async ({ principal, query }): Promise<BudgetTieCandidatesResponse> => ({
    candidates: await listTieCandidates(getDb(), principal, query),
  }),
});
