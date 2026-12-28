// budget-writes.ts: the budget screens' writes that go straight to the server, online only: the plan, who sees it, the
// household's categories, monthly repeats, and a transaction's receipt.

// Transactions and shares are queued writes instead (lib/offline-writes-budget.ts).
"use client";

import {
  aiImportSchema,
  apiFetch,
  budgetCategoryDeleteResponseSchema,
  budgetCategorySchema,
  budgetImportResultSchema,
  budgetMerchantSchema,
  budgetPlanSchema,
  budgetRepeatSchema,
  budgetSummarySchema,
  type BudgetCategory,
  type BudgetCategoryCreateBody,
  type BudgetCategoryDeleteResponse,
  type BudgetCategoryPatch,
  type BudgetImportResult,
  type BudgetMerchant,
  type BudgetMerchantPatch,
  type BudgetMerchantSplit,
  type BudgetPlan,
  type BudgetPlanBodyInput,
  type BudgetRepeat,
  type BudgetRepeatPatch,
  type NewBudgetImportBody,
  type NewBudgetMerchantBody,
  type NewBudgetRepeatBody,
  type BudgetSummary,
} from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";
import { reportEvent } from "@/lib/reports";

/** What a plan write names: the budget, the category, and the amount, arithmetic, and month. */
export interface PlanWrite {
  readonly budgetId: string;
  readonly categoryId: string;
  readonly body: BudgetPlanBodyInput;
}

/**
 * Sets or clears a category's planned amount (`PUT /budgets/:id/plan/:categoryId`, BUD-2).
 *
 * @returns The mutation; it refreshes the budget's figures and plans.
 */
export function useSetPlan() {
  return useApiMutation(
    ({ budgetId, categoryId, body }: PlanWrite, headers): Promise<BudgetPlan> =>
      apiFetch(budgetPlanSchema, `/budgets/${budgetId}/plan/${categoryId}`, {
        method: "PUT",
        body,
        headers,
      }),
    ["budget"],
  );
}

/**
 * Shares one's own budget, read only, with the adults named, in place of those before (`PUT /budgets/me/viewers`,
 * BUD-1).
 *
 * @returns The mutation, given the adults' ids; it refreshes the budgets.
 */
export function useSetViewers() {
  return useApiMutation(
    ({ memberIds }: { readonly memberIds: readonly string[] }, headers): Promise<BudgetSummary> =>
      apiFetch(budgetSummarySchema, "/budgets/me/viewers", {
        method: "PUT",
        body: { memberIds: [...memberIds] },
        headers,
      }),
    ["budget"],
  );
}

/**
 * The household's category writes (BUD-2): add one, change one (name, icon, position, archived), and delete one, which
 * the server archives instead once anything is filed under it.
 *
 * @returns The three mutations; each refreshes the budget.
 */
export function useCategoryWrites() {
  return {
    create: useApiMutation(
      (body: BudgetCategoryCreateBody, headers): Promise<BudgetCategory> =>
        apiFetch(budgetCategorySchema, "/budget/categories", { method: "POST", body, headers }),
      ["budget"],
    ),
    update: useApiMutation(
      (
        { id, patch }: { readonly id: string; readonly patch: BudgetCategoryPatch },
        headers,
      ): Promise<BudgetCategory> =>
        apiFetch(budgetCategorySchema, `/budget/categories/${id}`, {
          method: "PATCH",
          body: patch,
          headers,
        }),
      ["budget"],
    ),
    remove: useApiMutation(
      ({ id }: { readonly id: string }, headers): Promise<BudgetCategoryDeleteResponse> =>
        apiFetch(budgetCategoryDeleteResponseSchema, `/budget/categories/${id}`, {
          method: "DELETE",
          headers,
        }),
      ["budget"],
    ),
  };
}

/**
 * One's own monthly repeats (BUD-3): make one, change its day or copy for the months to come, and stop it. Online only,
 * since a repeat's copies are added by the server.
 *
 * @returns The three mutations; each refreshes the repeats and the budget's transactions.
 */
export function useRepeatWrites() {
  return {
    create: useApiMutation(
      (body: NewBudgetRepeatBody, headers): Promise<BudgetRepeat> =>
        apiFetch(budgetRepeatSchema, "/budget/repeats", { method: "POST", body, headers }),
      ["budget_entry"],
    ),
    update: useApiMutation(
      (
        { id, patch }: { readonly id: string; readonly patch: BudgetRepeatPatch },
        headers,
      ): Promise<BudgetRepeat> =>
        apiFetch(budgetRepeatSchema, `/budget/repeats/${id}`, {
          method: "PATCH",
          body: patch,
          headers,
        }),
      ["budget_entry"],
    ),
    stop: useApiMutation(
      ({ id }: { readonly id: string }, headers): Promise<undefined> =>
        apiFetch(z.undefined(), `/budget/repeats/${id}`, { method: "DELETE", headers }),
      ["budget_entry"],
    ),
  };
}

/**
 * Imports the lines chosen from a bank statement (`POST /budget/imports`, BUD-7). Online only: the import's lines come
 * from a file read on this screen, which a queued write couldn't keep.
 *
 * @returns The mutation, given the import's body; it refreshes the budget and its transactions.
 */
export function useImportStatement() {
  return useApiMutation(
    async (body: NewBudgetImportBody, headers): Promise<BudgetImportResult> => {
      const result = await apiFetch(budgetImportResultSchema, "/budget/imports", {
        method: "POST",
        body,
        headers,
      });
      const { added, skipped } = result.import;
      reportEvent({ name: "budget.statement_imported", fields: { added, skipped } });
      return result;
    },
    ["budget", "budget_entry"],
  );
}

/**
 * Undoes a statement import whole (`DELETE /budget/imports/:id`, BUD-7): the transactions it added go, from every
 * budget their shares were in. Online only.
 *
 * @returns The mutation, given the import's id; it refreshes the budget and its transactions.
 */
export function useUndoImport() {
  return useApiMutation(
    ({ id }: { readonly id: string }, headers): Promise<undefined> =>
      apiFetch(z.undefined(), `/budget/imports/${id}`, { method: "DELETE", headers }),
    ["budget", "budget_entry"],
  );
}

/**
 * Adds, changes, and merges the household's merchants, marks two not the same, forgets one of the signed-in adult's
 * own learned aliases, and sets their own split for one (`/budget/merchants`, BUD-9). Online only.
 *
 * @returns The mutations; each refreshes the merchants.
 */
export function useMerchantWrites() {
  return {
    add: useApiMutation(
      (body: NewBudgetMerchantBody, headers): Promise<BudgetMerchant> =>
        apiFetch(budgetMerchantSchema, "/budget/merchants", { method: "POST", body, headers }),
      ["budget"],
    ),
    update: useApiMutation(
      (
        { id, patch }: { readonly id: string; readonly patch: BudgetMerchantPatch },
        headers,
      ): Promise<BudgetMerchant> =>
        apiFetch(budgetMerchantSchema, `/budget/merchants/${id}`, {
          method: "PATCH",
          body: patch,
          headers,
        }),
      ["budget"],
    ),
    merge: useApiMutation(
      (
        { id, into }: { readonly id: string; readonly into: string },
        headers,
      ): Promise<BudgetMerchant> =>
        apiFetch(budgetMerchantSchema, `/budget/merchants/${id}/merge`, {
          method: "POST",
          body: { into },
          headers,
        }),
      ["budget", "budget_entry"],
    ),
    notSame: useApiMutation(
      ({ ids }: { readonly ids: readonly [string, string] }, headers): Promise<undefined> =>
        apiFetch(z.undefined(), "/budget/merchants/pairs", {
          method: "POST",
          body: { merchantIds: ids },
          headers,
        }),
      ["budget"],
    ),
    forget: useApiMutation(
      (
        { id, aliasId }: { readonly id: string; readonly aliasId: string },
        headers,
      ): Promise<BudgetMerchant> =>
        apiFetch(budgetMerchantSchema, `/budget/merchants/${id}/aliases/${aliasId}`, {
          method: "DELETE",
          headers,
        }),
      ["budget"],
    ),
    setSplit: useApiMutation(
      (
        { id, split }: { readonly id: string; readonly split: BudgetMerchantSplit | null },
        headers,
      ): Promise<BudgetMerchant> =>
        apiFetch(budgetMerchantSchema, `/budget/merchants/${id}/split`, {
          method: "PUT",
          body: { split },
          headers,
        }),
      ["budget"],
    ),
  };
}

/**
 * Keeps a file as a saved transaction's receipt, replacing any it had (`PUT /budget/entries/:id/receipt`, BUD-8,
 * #2040), sent as it is: the server judges it by its bytes. Online only, since a queued write can't hold a file.
 *
 * @returns The mutation; its input is the transaction's id and the file.
 */
export function useAttachReceipt() {
  return useApiMutation(
    ({ entryId, file }: { entryId: string; file: Blob }, headers) =>
      apiFetch(z.undefined(), `/budget/entries/${entryId}/receipt`, {
        method: "PUT",
        file,
        headers,
      }),
    ["budget_entry"],
  );
}

/**
 * Has the AI read a receipt for a saved transaction (`POST /budget/entries/:id/receipt/read`, BUD-8, #2040), so the
 * editor can offer what it says; the import is followed through `useAiImport`, which its notices refresh.
 *
 * @returns The mutation; its input is the transaction's id and the file, and it answers the import, queued.
 */
export function useStartReceiptRead() {
  return useApiMutation(
    ({ entryId, file }: { entryId: string; file: Blob }, headers) =>
      apiFetch(aiImportSchema, `/budget/entries/${entryId}/receipt/read`, {
        method: "POST",
        file,
        headers,
      }),
    ["ai_import"],
  );
}
