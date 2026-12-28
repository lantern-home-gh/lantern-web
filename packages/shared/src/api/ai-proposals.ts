// ai-proposals.ts: what an AI import proposes, as the review screen shows it and applying takes it: events,
// list items, meal entries, and spending from a receipt, each matched to the household where it could be.

import * as z from "zod";
import { MAX_MINOR } from "../budget/arithmetic";
import { plainDateSchema } from "../temporal";
import { clockTimeSchema } from "./devices";

/**
 * A proposed event: all day from `date` (to `endDate`, inclusive), or at `startTime` (to `endTime`, perhaps on
 * `endDate`) on the household's clock; `rrule` repeats it (RFC 5545, without DTSTART).
 */
export const eventProposalSchema = z.object({
  title: z.string().trim().min(1).max(200),
  date: plainDateSchema,
  startTime: clockTimeSchema.nullable(),
  endDate: plainDateSchema.nullable(),
  endTime: clockTimeSchema.nullable(),
  rrule: z.string().max(500).nullable(),
  location: z.string().max(500).nullable(),
  notes: z.string().max(4000).nullable(),
  /** The household's members it names; a name the household lacks is left out. */
  memberIds: z.array(z.uuid()),
});

export type EventProposal = z.infer<typeof eventProposalSchema>;

/** A proposed list item, for the list it names, or null for the reviewer to choose. */
export const listItemProposalSchema = z.object({
  text: z.string().trim().min(1).max(200),
  listId: z.uuid().nullable(),
});

export type ListItemProposal = z.infer<typeof listItemProposalSchema>;

/** A proposed meal, as free text, in the slot it names, or null for the reviewer to choose. */
/** The longest meal a proposal is applied with: a meal entry's free text (`newMealEntrySchema`). */
export const MEAL_PROPOSAL_MAX = 120;

export const mealProposalSchema = z.object({
  date: plainDateSchema,
  slotId: z.uuid().nullable(),
  // Up to 200 as stored, so an import read before the limit below still reads; applying takes MEAL_PROPOSAL_MAX.
  text: z.string().trim().min(1).max(200),
});

export type MealProposal = z.infer<typeof mealProposalSchema>;

/** An amount of a receipt, in minor units of the household's currency. */
const receiptAmountSchema = z.int().min(1).max(Number(MAX_MINOR));

/** One category's part of a receipt (#1774): its category, or null for the reviewer to choose, and its total. */
export const spendingPartSchema = z.object({
  categoryId: z.uuid().nullable(),
  amount: receiptAmountSchema,
});

export type SpendingPart = z.infer<typeof spendingPartSchema>;

/**
 * Spending a receipt shows (BUD-8): who was paid, the day, the total paid in minor units of the household's currency,
 * and the importer's budget category it was matched to by name, or null for the reviewer to choose. A receipt split
 * across categories (#1774) lists each one's part in `parts`, adding up to the total, `categoryId` its first's; one in
 * a single category has none, as every import read before has, so they still parse ({@link spendingParts}).
 */
export const spendingProposalSchema = z.object({
  payee: z.string().trim().min(1).max(200).nullable(),
  date: plainDateSchema,
  amount: receiptAmountSchema,
  categoryId: z.uuid().nullable(),
  parts: z.array(spendingPartSchema).max(10).default([]),
  /**
   * The merchant an alias matched the payee to as the receipt was read (BUD-9, #1829), null or absent for none, as
   * proposals read before have.
   */
  merchantId: z.uuid().nullable().optional(),
});

export type SpendingProposal = z.infer<typeof spendingProposalSchema>;

/**
 * A receipt's parts: its own, or the one part a receipt in one category is.
 *
 * @param spending - The proposal.
 * @returns Its parts, at least one.
 */
export function spendingParts(spending: SpendingProposal): SpendingPart[] {
  return spending.parts.length > 0
    ? spending.parts
    : [{ categoryId: spending.categoryId, amount: spending.amount }];
}

/** Everything one import proposes. Imports read before receipts were (BUD-8) have no spending. */
export const proposalsSchema = z.object({
  events: z.array(eventProposalSchema),
  listItems: z.array(listItemProposalSchema),
  meals: z.array(mealProposalSchema),
  spending: z.array(spendingProposalSchema).default([]),
});

export type Proposals = z.infer<typeof proposalsSchema>;
