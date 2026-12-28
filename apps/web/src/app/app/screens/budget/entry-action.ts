// entry-action.ts: what pressing a transaction opens, the same on the Transactions page and in a category opened in
// place on the Month page.

import { budgetShares, type BudgetEntry } from "@app/shared";

/** What a transaction's row opens: the editor, its share's Refile and Send back, or nothing (read only). */
export type EntryAction = "edit" | "share" | null;

/**
 * Decides what a transaction's row opens for the signed-in adult. Only the payer changes a transaction (the server
 * answers anyone else 403 `payer_only`), so their own payment opens the editor; a share of someone else's payment in
 * their own budget opens Refile and Send back (BUD-4); anything else, such as a payment in a budget shared with them,
 * is read only.
 *
 * @param entry - The transaction, as the budget shown reads it: its shares are that budget's.
 * @param meId - The signed-in adult, or null without one.
 * @returns What the row opens.
 */
export function entryAction(
  entry: Pick<BudgetEntry, "paidByMemberId" | "parts" | "share" | "split" | "amount">,
  meId: string | null,
): EntryAction {
  if (meId === null) return null;
  if (entry.paidByMemberId === meId) return "edit";
  return budgetShares(entry).some((share) => share.memberId === meId) ? "share" : null;
}
