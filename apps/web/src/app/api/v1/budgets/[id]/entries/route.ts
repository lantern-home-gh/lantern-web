// route.ts: GET /api/v1/budgets/:id/entries?month=&category=&q=: a month's transactions in a budget.

import { getDb, listBudgetEntries } from "@app/core";
import {
  budgetEntriesQuerySchema,
  type BudgetEntriesQuery,
  type BudgetEntriesResponse,
} from "@app/shared";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the budget. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Answers with the month's transactions that count in the budget, each with its share there, newest day first,
 * narrowed by a category and words in the payee or note (BUD-3). For the budget's owner and the adults it's shared
 * with: 403 for a child, the contributor, and displays; 404 for anyone else; 409 `budget_off`.
 */
export const GET = defineRoute<undefined, BudgetEntriesQuery, Params>({
  method: "GET",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  query: budgetEntriesQuerySchema,
  handler: async ({ principal, params, query }): Promise<BudgetEntriesResponse> => ({
    entries: await listBudgetEntries(getDb(), principal, params.id, query),
  }),
});
