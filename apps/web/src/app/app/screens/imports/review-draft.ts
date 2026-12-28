// review-draft.ts: an AI import's review as edited: each proposal chosen or not, with its fields, and the body Add sends
// for the chosen ones.

import type {
  AiApplyBody,
  AiImport,
  BudgetSplitPart,
  EventProposal,
  ListItemProposal,
  MealProposal,
  SpendingProposal,
} from "@app/shared";

/** A proposal as reviewed: its index in the import, whether it's chosen, and its fields as edited. */
export interface Reviewed<Proposal> {
  readonly index: number;
  readonly chosen: boolean;
  readonly proposal: Proposal;
}

/**
 * One category's part of a receipt as reviewed (#1775): its category, its amount (null while what's typed isn't one),
 * its own split between adults, and whether that split doesn't hold yet.
 */
export interface ReviewedPart {
  readonly categoryId: string | null;
  readonly amount: number | null;
  readonly split?: readonly BudgetSplitPart[];
  readonly invalid?: boolean;
}

/**
 * A receipt's spending as reviewed (BUD-8): the split worked out from its card, and whether its amount or split
 * doesn't hold yet, which holds Add back. A receipt split across categories (#1775) has two or more `parts`, each with
 * its own category, amount, and split, and then the proposal's own category and `split` aren't used.
 */
export type ReviewedSpending = Reviewed<SpendingProposal> & {
  readonly split?: readonly BudgetSplitPart[];
  readonly invalid?: boolean;
  readonly parts?: readonly ReviewedPart[];
};

/**
 * How much of a split receipt's total isn't in a part yet: below zero when the parts come to more.
 *
 * @param entry - The spending as reviewed, with its parts.
 * @returns The total less the parts, in minor units.
 */
export function partsLeft(entry: ReviewedSpending): number {
  return (entry.parts ?? []).reduce(
    (left, part) => left - (part.amount ?? 0),
    entry.proposal.amount,
  );
}

/**
 * Whether a receipt's spending holds as reviewed: a category and an amount, and for a split receipt every part with
 * its own, adding up to the total.
 *
 * @param entry - The spending as reviewed.
 * @returns True when Add may send it.
 */
function spendingHolds(entry: ReviewedSpending): boolean {
  if (entry.invalid === true) return false;
  const { parts } = entry;
  if (parts === undefined || parts.length < 2) return entry.proposal.categoryId !== null;
  return (
    parts.every(
      (part) => part.categoryId !== null && part.amount !== null && part.invalid !== true,
    ) && partsLeft(entry) === 0
  );
}

/** The review as edited. */
export interface Draft {
  readonly events: Reviewed<EventProposal>[];
  readonly listItems: Reviewed<ListItemProposal>[];
  readonly meals: Reviewed<MealProposal>[];
  readonly spending: ReviewedSpending[];
}

/**
 * The review's first state: everything chosen, as proposed.
 *
 * @param proposals - The import's proposals.
 * @returns The draft.
 */
export function draftOf(proposals: NonNullable<AiImport["proposals"]>): Draft {
  const reviewed = <Proposal>(items: readonly Proposal[]) =>
    items.map((proposal, index) => ({ index, chosen: true, proposal }));
  return {
    events: reviewed(proposals.events),
    listItems: reviewed(proposals.listItems),
    meals: reviewed(proposals.meals),
    // A receipt the model split across categories starts with its parts (#1775); one in a single category has none.
    spending: reviewed(proposals.spending).map((entry) =>
      entry.proposal.parts.length > 1 ? { ...entry, parts: entry.proposal.parts } : entry,
    ),
  };
}

/**
 * The body Add sends: the chosen proposals, each with its index, or null while a chosen item lacks its list, a chosen
 * meal its slot, or a chosen receipt its category or amount, or for a split receipt parts that each have theirs and
 * add up to the total.
 *
 * @param draft - The review.
 * @returns The body, or null.
 */
export function applyBodyOf(draft: Draft): AiApplyBody | null {
  const items = draft.listItems.filter((item) => item.chosen);
  const meals = draft.meals.filter((meal) => meal.chosen);
  if (items.some((item) => item.proposal.listId === null)) return null;
  if (meals.some((meal) => meal.proposal.slotId === null)) return null;
  const spending = draft.spending.filter((spent) => spent.chosen);
  if (!spending.every(spendingHolds)) return null;
  return {
    events: draft.events
      .filter((event) => event.chosen)
      .map(({ index, proposal }) => ({ ...proposal, index })),
    listItems: items.map(({ index, proposal }) => ({
      ...proposal,
      index,
      listId: proposal.listId ?? "",
    })),
    meals: meals.map(({ index, proposal }) => ({
      ...proposal,
      index,
      slotId: proposal.slotId ?? "",
    })),
    // One category and its split, or a split receipt's parts, each with its own (#1775).
    spending: spending.map(({ index, proposal, split, parts }) => ({
      payee: proposal.payee,
      date: proposal.date,
      amount: proposal.amount,
      // The merchant an alias matched as the receipt was read (#1829), applied with it.
      ...(proposal.merchantId == null ? {} : { merchantId: proposal.merchantId }),
      index,
      ...(parts !== undefined && parts.length > 1
        ? {
            parts: parts.map((part) => ({
              categoryId: part.categoryId ?? "",
              amount: part.amount ?? 0,
              ...(part.split === undefined ? {} : { split: [...part.split] }),
            })),
          }
        : {
            categoryId: proposal.categoryId ?? "",
            ...(split === undefined ? {} : { split: [...split] }),
          }),
    })),
  };
}
