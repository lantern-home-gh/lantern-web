// offline-writes-budget.ts: the budget's transaction and repayment writes as queued writes: made offline they
// pause, replay in order after a reload, and show at once through the budget's overlay (offline-budget.ts).

// Every write is safe to replay (BUD-3): an add carries the id its browser minted, a change sets values, a delete or a
// send back already done changes nothing, and each request is built from its variables alone, so a write restored from
// IndexedDB sends exactly what was made.
"use client";

import type { QueryClient } from "@tanstack/react-query";
import {
  apiFetch,
  budgetEntrySchema,
  budgetSettlementSchema,
  type BudgetEntry,
  type BudgetSettlement,
  type NewBudgetEntryBody,
  type NewBudgetSettlementBody,
} from "@app/shared";
import * as z from "zod";
import { requestRefresh } from "./change-stream";
import { QUEUED_DEFAULTS, sendQueued, useOfflineWrite, type Queued } from "./offline-writes";
import { queryKeys } from "./query-keys";

/** The budget's writes, by mutation key. These never change: a write queued under a key replays under it. */
export const BUDGET_WRITES = {
  create: ["offline-write", "budget_entry", "create"],
  update: ["offline-write", "budget_entry", "update"],
  remove: ["offline-write", "budget_entry", "remove"],
  refile: ["offline-write", "budget_entry", "refile"],
  sendBack: ["offline-write", "budget_entry", "send-back"],
  settle: ["offline-write", "budget_entry", "settle"],
  unsettle: ["offline-write", "budget_entry", "unsettle"],
  tie: ["offline-write", "budget_entry", "tie"],
  untie: ["offline-write", "budget_entry", "untie"],
} as const;

/** What an add carries: the body, its id minted in the browser, and who pays, for the overlay. */
export interface EntryCreateVariables {
  readonly body: NewBudgetEntryBody & { readonly id: string };
  readonly payerId: string;
}

/** What a change carries: the transaction and the fields it sets. */
export interface EntryUpdateVariables {
  readonly id: string;
  readonly body: Partial<Omit<NewBudgetEntryBody, "id">>;
}

/** What a delete carries. */
export interface EntryRemoveVariables {
  readonly id: string;
}

/** What a refile carries: one's own share and the category it's filed under now. */
export interface ShareRefileVariables {
  readonly shareId: string;
  readonly categoryId: string;
}

/** What a send back carries. */
export interface ShareSendBackVariables {
  readonly shareId: string;
}

/** What a repayment carries: its body, the id minted in the browser. */
export interface SettleVariables {
  readonly body: NewBudgetSettlementBody & { readonly id: string };
}

/** What taking a repayment back carries. */
export interface UnsettleVariables {
  readonly id: string;
}

/** One side of a tie as the overlay shows it on the other (BUD-10): its payee, day, and what it brings to the tie. */
export interface TieSide {
  readonly id: string;
  readonly payee: string | null;
  readonly date: string;
  /**
   * What it has left to bring, in minor units: the income's total, or the expense's own share, less what its ties
   * already take.
   */
  readonly amount: number;
  /** How many ties it had already. Optional, as ties queued before many-to-many lack it. */
  readonly ties?: number;
}

/** What tying carries: the income and the expense, enough of each for the overlay to show the tie at once. */
export interface TieVariables {
  readonly income: TieSide;
  readonly expense: TieSide;
}

/** What untying carries: either side, and the other side of the one tie to untie, or none for every tie. */
export interface UntieVariables {
  readonly id: string;
  readonly with?: string;
}

/**
 * Registers what each budget write does, so one restored from the offline cache can run after a reload. Called once
 * per query client, before the cache is restored.
 *
 * @param client - The query client.
 */
export function registerBudgetWrites(client: QueryClient): void {
  // Every write refreshes the transactions and the figures that add them up, in one batch with its own notice.
  const onSettled = () => requestRefresh(client, [["budget_entry"], queryKeys.budget.all]);
  client.setMutationDefaults<BudgetEntry, Error, EntryCreateVariables & Queued>(
    BUDGET_WRITES.create,
    {
      ...QUEUED_DEFAULTS,
      mutationFn: (v) =>
        sendQueued(v, ({ headers, signal }) =>
          apiFetch(budgetEntrySchema, "/budget/entries", {
            method: "POST",
            body: v.body,
            headers,
            signal,
          }),
        ),
      onSettled,
    },
  );
  client.setMutationDefaults<BudgetEntry, Error, EntryUpdateVariables & Queued>(
    BUDGET_WRITES.update,
    {
      ...QUEUED_DEFAULTS,
      mutationFn: (v) =>
        sendQueued(v, ({ headers, signal }) =>
          apiFetch(budgetEntrySchema, `/budget/entries/${v.id}`, {
            method: "PATCH",
            body: v.body,
            headers,
            signal,
          }),
        ),
      onSettled,
    },
  );
  client.setMutationDefaults<undefined, Error, EntryRemoveVariables & Queued>(
    BUDGET_WRITES.remove,
    {
      ...QUEUED_DEFAULTS,
      mutationFn: (v) =>
        sendQueued(v, ({ headers, signal }) =>
          apiFetch(z.undefined(), `/budget/entries/${v.id}`, { method: "DELETE", headers, signal }),
        ),
      onSettled,
    },
  );
  client.setMutationDefaults<BudgetEntry, Error, ShareRefileVariables & Queued>(
    BUDGET_WRITES.refile,
    {
      ...QUEUED_DEFAULTS,
      mutationFn: (v) =>
        sendQueued(v, ({ headers, signal }) =>
          apiFetch(budgetEntrySchema, `/budget/shares/${v.shareId}`, {
            method: "PATCH",
            body: { categoryId: v.categoryId },
            headers,
            signal,
          }),
        ),
      onSettled,
    },
  );
  client.setMutationDefaults<undefined, Error, ShareSendBackVariables & Queued>(
    BUDGET_WRITES.sendBack,
    {
      ...QUEUED_DEFAULTS,
      mutationFn: (v) =>
        sendQueued(v, ({ headers, signal }) =>
          apiFetch(z.undefined(), `/budget/shares/${v.shareId}/send-back`, {
            method: "POST",
            headers,
            signal,
          }),
        ),
      onSettled,
    },
  );
  client.setMutationDefaults<BudgetSettlement, Error, SettleVariables & Queued>(
    BUDGET_WRITES.settle,
    {
      ...QUEUED_DEFAULTS,
      mutationFn: (v) =>
        sendQueued(v, ({ headers, signal }) =>
          apiFetch(budgetSettlementSchema, "/budget/settlements", {
            method: "POST",
            body: v.body,
            headers,
            signal,
          }),
        ),
      onSettled,
    },
  );
  // Ties replay safely (BUD-10, #1891, #1992): the same tie, or untying what's untied, changes nothing. An untie queued
  // before many-to-many has no `with`, and unties every tie of its transaction, as it did then.
  client.setMutationDefaults<undefined, Error, TieVariables & Queued>(BUDGET_WRITES.tie, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(z.undefined(), "/budget/ties", {
          method: "PUT",
          body: { incomeId: v.income.id, expenseId: v.expense.id },
          headers,
          signal,
        }),
      ),
    onSettled,
  });
  client.setMutationDefaults<undefined, Error, UntieVariables & Queued>(BUDGET_WRITES.untie, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(
          z.undefined(),
          `/budget/ties/${v.id}${v.with === undefined ? "" : `?with=${v.with}`}`,
          { method: "DELETE", headers, signal },
        ),
      ),
    onSettled,
  });
  client.setMutationDefaults<undefined, Error, UnsettleVariables & Queued>(BUDGET_WRITES.unsettle, {
    ...QUEUED_DEFAULTS,
    mutationFn: (v) =>
      sendQueued(v, ({ headers, signal }) =>
        apiFetch(z.undefined(), `/budget/settlements/${v.id}`, {
          method: "DELETE",
          headers,
          signal,
        }),
      ),
    onSettled,
  });
}

/**
 * The budget's queued writes for a screen. Each resolves once the write is saved or queued, and rejects when the server
 * refuses it.
 *
 * @returns `create`, `update`, `remove`, `refile`, `sendBack`, `settle`, `unsettle`, `tie`, and `untie`.
 */
export function useBudgetWrites() {
  const create = useOfflineWrite<EntryCreateVariables>(BUDGET_WRITES.create);
  const update = useOfflineWrite<EntryUpdateVariables>(BUDGET_WRITES.update);
  const remove = useOfflineWrite<EntryRemoveVariables>(BUDGET_WRITES.remove);
  const refile = useOfflineWrite<ShareRefileVariables>(BUDGET_WRITES.refile);
  const sendBack = useOfflineWrite<ShareSendBackVariables>(BUDGET_WRITES.sendBack);
  const settle = useOfflineWrite<SettleVariables>(BUDGET_WRITES.settle);
  const unsettle = useOfflineWrite<UnsettleVariables>(BUDGET_WRITES.unsettle);
  const tie = useOfflineWrite<TieVariables>(BUDGET_WRITES.tie);
  const untie = useOfflineWrite<UntieVariables>(BUDGET_WRITES.untie);
  return {
    pending:
      create.isPending ||
      update.isPending ||
      remove.isPending ||
      refile.isPending ||
      sendBack.isPending ||
      settle.isPending ||
      unsettle.isPending ||
      tie.isPending ||
      untie.isPending,
    create: (body: EntryCreateVariables["body"], payerId: string) =>
      create.mutateAsync({ body, payerId, label: body.payee ?? undefined }),
    update: (id: string, body: EntryUpdateVariables["body"]) =>
      update.mutateAsync({ id, body, label: body.payee ?? undefined }),
    remove: (entry: Pick<BudgetEntry, "id" | "payee">) =>
      remove.mutateAsync({ id: entry.id, label: entry.payee ?? undefined }),
    refile: (shareId: string, categoryId: string) => refile.mutateAsync({ shareId, categoryId }),
    sendBack: (shareId: string) => sendBack.mutateAsync({ shareId }),
    settle: (body: SettleVariables["body"]) => settle.mutateAsync({ body }),
    unsettle: (id: string) => unsettle.mutateAsync({ id }),
    tie: (variables: TieVariables) =>
      tie.mutateAsync({ ...variables, label: variables.income.payee ?? undefined }),
    untie: (id: string, other?: string) =>
      untie.mutateAsync(other === undefined ? { id } : { id, with: other }),
  };
}
