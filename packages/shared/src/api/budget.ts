// budget.ts: the budget on the wire (SPEC Section 6.18): the budgets a person may open, who theirs is shared with, the
// household's categories, each adult's plan, transactions, the month's and year's figures, and balances.

import * as z from "zod";
import { MAX_EXPRESSION_LENGTH, MAX_MINOR } from "../budget/arithmetic";
import { budgetIconSchema } from "../budget/icons";
import { instantSchema, plainDateSchema, yearMonthSchema } from "../temporal";

/** The most adults one budget can be shared with: everyone in a household, with room to spare. */
export const MAX_BUDGET_VIEWERS = 50;

/**
 * The newest transaction an adult entered themselves (#1821), by when it was entered rather than its day: typed, a
 * receipt, or a statement's line, never a repeat's copy, which nobody entered; from any month.
 */
export const budgetLastEntrySchema = z.object({
  enteredAt: instantSchema,
  payee: z.string().nullable(),
});

/** A budget a person may open: their own, which they write, or one shared with them, read only (BUD-1). */
export const budgetSummarySchema = z.object({
  id: z.uuid(),
  /** Whose budget it is. */
  memberId: z.uuid(),
  /** True for the signed-in adult's own budget. */
  mine: z.boolean(),
  /**
   * The adults it's shared with, active adults and admins only: listed on the owner's own budget, and empty on one
   * shared with someone else, whose other viewers aren't theirs to see.
   */
  viewerIds: z.array(z.uuid()),
  /**
   * On one's own budget, the newest transaction one entered (#1821), null for none yet; absent on a budget shared with
   * one, and from a server or a cache from before it, which readers take as unknown.
   */
  lastEntry: budgetLastEntrySchema.nullable().optional(),
});

/** GET /budgets: the person's own budget first, then those shared with them in the household's member order. */
export const budgetsResponseSchema = z.object({ budgets: z.array(budgetSummarySchema) });

/** Body of PUT /budgets/me/viewers: the adults to share one's own budget with, replacing the list before. */
export const budgetViewersBodySchema = z.object({
  memberIds: z.array(z.uuid()).max(MAX_BUDGET_VIEWERS),
});

/** Whether a category holds money coming in or going out (BUD-2). */
export const BUDGET_CATEGORY_KINDS = ["income", "expense"] as const;

/** One of the household's budget categories, shared by every budget (BUD-2). */
export const budgetCategorySchema = z.object({
  id: z.uuid(),
  kind: z.enum(BUDGET_CATEGORY_KINDS),
  name: z.string(),
  /** Kept from before icons (#1721); the screens no longer show it. */
  emoji: z.string().nullable(),
  /**
   * The icon beside its name, or null for the default tag. One this version doesn't know, from a newer server, and a
   * category cached before icons, read as null.
   */
  icon: budgetIconSchema.nullable().catch(null).default(null),
  /** Its position among its kind's categories, from 0. */
  sortOrder: z.int().min(0),
  /** An archived category keeps its transactions and plans but isn't offered for new ones. */
  archived: z.boolean(),
  /**
   * Whether the charts that compare categories draw it (#1820): off for rent or a mortgage, which would make every
   * other category's bar a sliver. Totals, tables, and figures count it either way. True when left out, as a server or
   * cache from before it has it.
   */
  inCharts: z.boolean().catch(true).default(true),
});

/** GET /budget/categories: every category, archived ones too, income first, each kind in its order. */
export const budgetCategoriesResponseSchema = z.object({
  categories: z.array(budgetCategorySchema),
});

const categoryName = z.string().trim().min(1).max(60);
const categoryEmoji = z.string().trim().min(1).max(16).nullable();

/** Body of POST /budget/categories: a new category, last of its kind. Its kind never changes afterwards. */
export const budgetCategoryCreateSchema = z.object({
  kind: z.enum(BUDGET_CATEGORY_KINDS),
  name: categoryName,
  emoji: categoryEmoji.default(null),
  icon: budgetIconSchema.nullable().default(null),
});

/** Body of PATCH /budget/categories/:id: what changes; `sortOrder` is the position wanted among its kind. */
export const budgetCategoryPatchSchema = z
  .object({
    name: categoryName,
    emoji: categoryEmoji,
    icon: budgetIconSchema.nullable(),
    sortOrder: z.int().min(0),
    archived: z.boolean(),
    inCharts: z.boolean(),
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: "Nothing to change" });

/** What DELETE /budget/categories/:id did: deleted it, or archived it since transactions are filed under it. */
export const budgetCategoryDeleteResponseSchema = z.object({ archived: z.boolean() });

/** An amount in minor units on the wire: a whole number within `MAX_MINOR` either way, safe as a JavaScript number. */
export const minorAmountSchema = z.int().min(-Number(MAX_MINOR)).max(Number(MAX_MINOR));

/** One of a plan's two amounts: minor units and the arithmetic typed for them, if any. */
const planPartSchema = z.object({
  amount: minorAmountSchema,
  expression: z.string().nullable(),
});

/** A category's plan for one month (BUD-2). */
export const budgetPlanRowSchema = z.object({
  categoryId: z.uuid(),
  /** What's planned that month: the month's own amount, else every month's. */
  amount: minorAmountSchema,
  /** The every-month amount, if one is set. */
  everyMonth: planPartSchema.nullable(),
  /** The month's own amount, which overrides every month's for that month alone, if one is set. */
  month: planPartSchema.nullable(),
});

/** GET /budgets/:id/plan: the month asked for, and each category with a plan, ordered as the categories are. */
export const budgetPlanSchema = z.object({
  month: yearMonthSchema,
  plans: z.array(budgetPlanRowSchema),
});

/** Query of GET /budgets/:id/plan. */
export const budgetPlanQuerySchema = z.object({ month: yearMonthSchema });

/**
 * Body of PUT /budgets/:id/plan/:categoryId: the amount (null clears it), the arithmetic typed for it, and the month it's
 * for (null for every month).
 */
export const budgetPlanBodySchema = z.object({
  amount: minorAmountSchema.min(0).nullable(),
  expression: z.string().trim().min(1).max(MAX_EXPRESSION_LENGTH).nullable().default(null),
  month: yearMonthSchema.nullable().default(null),
});

/** Where a transaction came from (BUD-3): typed in, a bank's CSV, a receipt the AI read, or a repeat's monthly copy. */
export const BUDGET_ENTRY_SOURCES = ["typed", "csv", "receipt", "repeat"] as const;

/** The part of a transaction that counts in one adult's budget (BUD-4), filed under their own category. */
export const budgetShareSchema = z.object({
  id: z.uuid(),
  memberId: z.uuid(),
  categoryId: z.uuid(),
  /** Minor units, with the total's sign. */
  amount: minorAmountSchema,
  /** Who put it in this budget: its own adult, or the payer who split it with them. */
  addedByMemberId: z.uuid(),
});

/** One adult's part of a split, in minor units with the total's sign or zero (BUD-4). */
export const budgetSplitPartSchema = z.object({ memberId: z.uuid(), amount: minorAmountSchema });

/** A split: every adult's part, the payer's included, adding up to the total. */
export const budgetSplitSchema = z.array(budgetSplitPartSchema).min(1).max(MAX_BUDGET_VIEWERS);

/** The most categories one bill spreads over (BUD-9). */
export const MAX_ENTRY_PARTS = 12;

/**
 * A bill's total in one category, as one budget sees it (BUD-9): the payer's category and the part's amount, that
 * budget's share of it (null when it has none), and every adult's share of it for the payer alone.
 */
export const budgetEntryPartSchema = z.object({
  id: z.uuid(),
  categoryId: z.uuid(),
  /** Minor units, with the total's sign. */
  amount: minorAmountSchema,
  share: budgetShareSchema.nullable(),
  split: z.array(budgetSplitPartSchema).nullable(),
});

/**
 * The other side of a tie (BUD-10): the transaction, its payee and day, and how much the tie takes out of the totals,
 * worked out when read (`allocateTies`).
 */
export const budgetTieSchema = z.object({
  entryId: z.uuid(),
  payee: z.string().nullable(),
  date: plainDateSchema,
  amount: minorAmountSchema,
  /**
   * How many other ties the other side has, so a screen can tell when this transaction is one of several another pays
   * back, or is paid back by, and can take no more ties (`docs/decisions/1990-paid-back-several.md`). Optional, as
   * ties read before many-to-many lack it, which readers take as none.
   */
  otherTies: z.number().int().min(0).optional(),
});

/** The other side of a tie. */
export type BudgetTie = z.infer<typeof budgetTieSchema>;

/** Body of PUT /budget/ties: an income and the expense it pays back (BUD-10). */
export const budgetTieBodySchema = z.object({ incomeId: z.uuid(), expenseId: z.uuid() });

/** Body of PUT /budget/ties. */
export type BudgetTieBody = z.infer<typeof budgetTieBodySchema>;

/**
 * Query of DELETE /budget/ties/:id (BUD-10): the other side of the one tie to untie; without it, every tie of the
 * transaction goes, as apps from before many-to-many expect.
 */
export const budgetUntieQuerySchema = z.object({ with: z.uuid().optional() });

/** Query of DELETE /budget/ties/:id. */
export type BudgetUntieQuery = z.infer<typeof budgetUntieQuerySchema>;

/** Query of GET /budget/ties/candidates (BUD-10): the transaction to tie, words in the payee, and how many. */
export const budgetTieCandidatesQuerySchema = z.object({
  entry: z.uuid(),
  q: z.string().trim().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

/** Query of GET /budget/ties/candidates. */
export type BudgetTieCandidatesQuery = z.infer<typeof budgetTieCandidatesQuerySchema>;

/**
 * A transaction the other side of a tie can be chosen from (BUD-10): its payee, day, total, and what it has left to
 * bring to a tie, an income's total or the adult's own share of an expense less what its ties already take.
 */
export const budgetTieCandidateSchema = z.object({
  id: z.uuid(),
  payee: z.string().nullable(),
  date: plainDateSchema,
  amount: minorAmountSchema,
  tieAmount: minorAmountSchema,
  /** How many ties it already has. Optional, as servers from before many-to-many leave it out. */
  ties: z.number().int().min(0).optional(),
});

/** A tie's candidate. */
export type BudgetTieCandidate = z.infer<typeof budgetTieCandidateSchema>;

/** Response of GET /budget/ties/candidates: nearest in date first. */
export const budgetTieCandidatesResponseSchema = z.object({
  candidates: z.array(budgetTieCandidateSchema),
});

/** Response of GET /budget/ties/candidates. */
export type BudgetTieCandidatesResponse = z.infer<typeof budgetTieCandidatesResponseSchema>;

/**
 * A transaction as one budget sees it (BUD-3): its total, day, payee, and note, who paid, where it came from, and the
 * share that counts in that budget.
 */
export const budgetEntrySchema = z.object({
  id: z.uuid(),
  date: plainDateSchema,
  /** The total in minor units; a refund is negative. */
  amount: minorAmountSchema,
  payee: z.string().nullable(),
  note: z.string().nullable(),
  paidByMemberId: z.uuid(),
  source: z.enum(BUDGET_ENTRY_SOURCES),
  repeatId: z.uuid().nullable(),
  /**
   * The household's merchant it was with (BUD-9), null for none. Optional, as transactions a browser cached or queued
   * before merchants lack it, which readers take as none.
   */
  merchantId: z.uuid().nullable().optional(),
  /**
   * Its total by category, in the bill's order (BUD-9): one part for most. Optional, as a server or a queued write
   * from before parts has none, which readers take as the one `share` and `split` describe (`entryParts`).
   */
  parts: z.array(budgetEntryPartSchema).optional(),
  /**
   * The budget's whole share across the parts, filed under its largest part's category. Kept for one release for the
   * bundles from before parts (#1828); readers go through `entryParts`.
   */
  share: budgetShareSchema,
  /** Every adult's part of the whole, for the payer; null for anyone else (BUD-4). Kept with `share`. */
  split: z.array(budgetSplitPartSchema).nullable(),
  /**
   * Whether a receipt an AI import read is kept on it (BUD-8). Optional, as transactions a browser cached or queued
   * before receipts lack it, and readers take a missing one as no receipt.
   */
  hasReceipt: z.boolean().optional(),
  /**
   * On an income, the expenses it pays back (BUD-10); on an expense, the incomes that pay it back, in the order they
   * were tied. Only in the payer's own budget, which holds both sides (`tieShows`). Optional, as transactions a
   * browser cached or queued before many-to-many lack them: readers go through `paysBackTies` and `paidBackByTies`,
   * which fall back to `paysBack` and `paidBackBy`.
   */
  paysBackTies: z.array(budgetTieSchema).optional(),
  paidBackByTies: z.array(budgetTieSchema).optional(),
  /**
   * The first of each, null for none, kept for one release for apps from before many-to-many. Optional, as
   * transactions a browser cached or queued before ties lack them.
   */
  paysBack: budgetTieSchema.nullable().optional(),
  paidBackBy: budgetTieSchema.nullable().optional(),
});

/** GET /budgets/:id/entries: a month's transactions in a budget, newest day first. */
export const budgetEntriesResponseSchema = z.object({ entries: z.array(budgetEntrySchema) });

/** Query of GET /budgets/:id/entries: the month, and optionally one category and words in the payee or note. */
export const budgetEntriesQuerySchema = z.object({
  month: yearMonthSchema,
  category: z.uuid().optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

const entryFields = {
  date: plainDateSchema,
  amount: minorAmountSchema.refine((amount) => amount !== 0, "A transaction moves some money"),
  payee: z.string().trim().min(1).max(200).nullable(),
  note: z.string().trim().min(1).max(1000).nullable(),
  /** The category it's filed under in the payer's budget, and where the others' shares start. */
  categoryId: z.uuid(),
  /** The split; left out, the whole is the payer's (and a change keeps the others' shares). */
  split: budgetSplitSchema,
  /** The household's merchant it was with (BUD-9), null for none; the payee stays as written. */
  merchantId: z.uuid().nullable(),
  /**
   * True when the person confirmed or picked the merchant for this payee, which keeps the payee's text as one of the
   * merchant's aliases in the same write (#1829).
   */
  learnAlias: z.boolean(),
  /**
   * The bill's total by category (BUD-9), adding up to the total, each with its own split; in place of `categoryId`
   * and `split`, which stay as the one-part shorthand.
   */
  parts: z
    .array(
      z.object({
        categoryId: z.uuid(),
        amount: minorAmountSchema.refine((amount) => amount !== 0, "A part moves some money"),
        split: budgetSplitSchema.optional(),
      }),
    )
    .min(1)
    .max(MAX_ENTRY_PARTS),
};

/**
 * Whether a body gives its category either as parts or as the one-part shorthand, never both.
 *
 * @param body - The body.
 * @param body.categoryId - The shorthand's category.
 * @param body.split - The shorthand's split.
 * @param body.parts - The parts.
 * @returns True unless it gives parts beside a category or a split.
 */
function onePartOrParts(body: { categoryId?: unknown; split?: unknown; parts?: unknown }): boolean {
  return body.parts === undefined || (body.categoryId === undefined && body.split === undefined);
}

/**
 * Body of POST /budget/entries: a transaction the caller paid or received, whole in their own budget or split. `id` is
 * minted in the browser (UUIDv7), so a replay answers with the same transaction.
 */
export const newBudgetEntrySchema = z
  .object({
    id: z.uuid().optional(),
    ...entryFields,
    categoryId: entryFields.categoryId.optional(),
    split: budgetSplitSchema.optional(),
    parts: entryFields.parts.optional(),
    payee: entryFields.payee.default(null),
    note: entryFields.note.default(null),
    merchantId: entryFields.merchantId.default(null),
    learnAlias: entryFields.learnAlias.optional(),
  })
  .refine((body) => body.parts !== undefined || body.categoryId !== undefined, {
    message: "A transaction needs a category or its parts",
  })
  .refine(onePartOrParts, { message: "Parts take the place of a category and a split" });

/** What each month's copy of a repeat is (BUD-3): a transaction's fields but its day, which the repeat sets. */
export const budgetRepeatEntrySchema = z.object({
  amount: entryFields.amount,
  payee: entryFields.payee.default(null),
  note: entryFields.note.default(null),
  categoryId: entryFields.categoryId,
  split: budgetSplitSchema.optional(),
});

/** The day of the month a repeat's copies take; a shorter month takes its last day. */
const dayOfMonthSchema = z.int().min(1).max(31);

/** A transaction that repeats monthly (BUD-3): its copy, the day of the month, and the month its next copy is for. */
export const budgetRepeatSchema = z.object({
  id: z.uuid(),
  dayOfMonth: dayOfMonthSchema,
  entry: budgetRepeatEntrySchema,
  nextMonth: yearMonthSchema,
});

/** GET /budget/repeats: the caller's repeats still going. */
export const budgetRepeatsResponseSchema = z.object({ repeats: z.array(budgetRepeatSchema) });

/**
 * Body of POST /budget/repeats: a repeat the caller pays, its first copy in `startMonth` (the editor's next month, since
 * the transaction typed is this month's); `id` may be minted in the browser.
 */
export const newBudgetRepeatSchema = z.object({
  id: z.uuid().optional(),
  dayOfMonth: dayOfMonthSchema,
  entry: budgetRepeatEntrySchema,
  startMonth: yearMonthSchema,
});

/** Body of PATCH /budget/repeats/:id: a new day or copy for the months still to come. */
export const budgetRepeatPatchSchema = z
  .object({ dayOfMonth: dayOfMonthSchema, entry: budgetRepeatEntrySchema })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: "Nothing to change" });

/** Body of PATCH /budget/entries/:id: what changes, the payer's alone. */
export const budgetEntryPatchSchema = z
  .object(entryFields)
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: "Nothing to change" })
  .refine(onePartOrParts, { message: "Parts take the place of a category and a split" });

/** Body of PATCH /budget/shares/:id: the category the share's own adult files it under. */
export const budgetShareRefileSchema = z.object({ categoryId: z.uuid() });

/** A figure's amount: whole minor units, a total or a difference, so not bounded by one amount's limit. */
const figureSchema = z.int();

/** A total planned and actual, and actual less planned. */
const totalsSchema = z.object({
  planned: figureSchema,
  actual: figureSchema,
  difference: figureSchema,
});

/**
 * A category's largest transactions for the period (#1909), by what each counts there in the budgets read, netted, for
 * the Sankey's tooltips (`categoryTops`). Optional, since a server from before them leaves it out.
 */
const categoryTopsSchema = z
  .array(
    z.object({
      categoryId: z.uuid(),
      entries: z.array(
        z.object({
          entryId: z.uuid(),
          payee: z.string().nullable(),
          date: plainDateSchema,
          amount: figureSchema,
        }),
      ),
      more: z.int().min(0),
    }),
  )
  .optional();

/** GET /budgets/:id/month: the month asked for and its figures, as `monthFigures` works them out (BUD-6). */
export const budgetMonthSchema = z.object({
  month: yearMonthSchema,
  categories: z.array(
    z.object({
      categoryId: z.uuid(),
      kind: z.enum(BUDGET_CATEGORY_KINDS),
      planned: figureSchema,
      actual: figureSchema,
      difference: figureSchema,
      ratio: z.number().nullable(),
      status: z.enum(["over", "on_track", "below", "on_plan"]),
    }),
  ),
  income: totalsSchema,
  expenses: totalsSchema,
  leftOver: totalsSchema,
  savingsRate: z.object({ planned: z.number().nullable(), actual: z.number().nullable() }),
  insights: z.object({
    overBudget: z.array(z.uuid()),
    biggestExpense: z.uuid().nullable(),
    leftToSpend: figureSchema,
  }),
  top: categoryTopsSchema,
});

/** Twelve months' figures, January first. */
const monthsSchema = z.array(figureSchema).length(12);

/** GET /budgets/:id/year: the year asked for and its figures, as `yearFigures` works them out (BUD-6). */
export const budgetYearSchema = z.object({
  year: z.int(),
  categories: z.array(
    z.object({
      categoryId: z.uuid(),
      kind: z.enum(BUDGET_CATEGORY_KINDS),
      months: monthsSchema,
      total: figureSchema,
      average: figureSchema.nullable(),
      annualPlan: figureSchema,
      ratio: z.number().nullable(),
    }),
  ),
  income: z.object({ total: figureSchema, annualPlan: figureSchema }),
  expenses: z.object({ total: figureSchema, annualPlan: figureSchema }),
  leftOverByMonth: monthsSchema,
  runningLeftOver: monthsSchema,
  savingsRate: z.number().nullable(),
  top: categoryTopsSchema,
});

/** Query of GET /budgets/:id/month. */
export const budgetMonthQuerySchema = z.object({ month: yearMonthSchema });

/** Query of GET /budgets/:id/year. */
export const budgetYearQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2200),
});

/** A budget's id in a read's path, or `household` for the Household view: one's own and those shared with one. */
export const budgetViewIdSchema = z.union([z.uuid(), z.literal("household")]);

export type BudgetMonth = z.infer<typeof budgetMonthSchema>;
export type BudgetYear = z.infer<typeof budgetYearSchema>;
export type BudgetMonthQuery = z.infer<typeof budgetMonthQuerySchema>;
export type BudgetYearQuery = z.infer<typeof budgetYearQuerySchema>;
export type BudgetSplitPart = z.infer<typeof budgetSplitPartSchema>;
export type BudgetShareRefile = z.infer<typeof budgetShareRefileSchema>;
export type BudgetEntrySource = (typeof BUDGET_ENTRY_SOURCES)[number];
export type BudgetShare = z.infer<typeof budgetShareSchema>;
export type BudgetEntry = z.infer<typeof budgetEntrySchema>;
export type BudgetEntriesResponse = z.infer<typeof budgetEntriesResponseSchema>;
export type BudgetEntriesQuery = z.infer<typeof budgetEntriesQuerySchema>;
export type NewBudgetEntry = z.infer<typeof newBudgetEntrySchema>;
export type NewBudgetEntryBody = z.input<typeof newBudgetEntrySchema>;
export type BudgetEntryPatch = z.infer<typeof budgetEntryPatchSchema>;

export type BudgetPlanRow = z.infer<typeof budgetPlanRowSchema>;
export type BudgetPlan = z.infer<typeof budgetPlanSchema>;
export type BudgetPlanQuery = z.infer<typeof budgetPlanQuerySchema>;
export type BudgetPlanBody = z.infer<typeof budgetPlanBodySchema>;
export type BudgetPlanBodyInput = z.input<typeof budgetPlanBodySchema>;

export type BudgetCategoryKind = (typeof BUDGET_CATEGORY_KINDS)[number];
export type BudgetCategory = z.infer<typeof budgetCategorySchema>;
export type BudgetCategoriesResponse = z.infer<typeof budgetCategoriesResponseSchema>;
export type BudgetCategoryCreate = z.infer<typeof budgetCategoryCreateSchema>;
export type BudgetCategoryCreateBody = z.input<typeof budgetCategoryCreateSchema>;
export type BudgetCategoryPatch = z.infer<typeof budgetCategoryPatchSchema>;
export type BudgetCategoryDeleteResponse = z.infer<typeof budgetCategoryDeleteResponseSchema>;
export type BudgetLastEntry = z.infer<typeof budgetLastEntrySchema>;
export type BudgetEntryPart = z.infer<typeof budgetEntryPartSchema>;
export type BudgetSummary = z.infer<typeof budgetSummarySchema>;
export type BudgetsResponse = z.infer<typeof budgetsResponseSchema>;
export type BudgetViewersBody = z.infer<typeof budgetViewersBodySchema>;

/** One split or repayment behind a balance, from the reader's side. */
export const budgetBalanceItemSchema = z.object({
  kind: z.enum(["split", "settlement"]),
  /** The transaction's id for a split, the settlement's for a repayment. */
  id: z.uuid(),
  date: plainDateSchema,
  /** The payee for a split, the note for a repayment. */
  label: z.string().nullable(),
  /** Above zero it adds to what the other owes the reader; below zero, to what the reader owes them. */
  amount: figureSchema,
  /**
   * The month a repayment was for, or null for one toward the whole balance and for a split, which its day places.
   * Optional, as balances a browser cached before repayments had months lack it.
   */
  month: yearMonthSchema.nullable().optional(),
});

/** The reader's balance with one other adult (BUD-5): above zero they owe the reader, below zero the reader owes them. */
export const budgetBalanceSchema = z.object({
  memberId: z.uuid(),
  amount: figureSchema,
  items: z.array(budgetBalanceItemSchema),
});

/** GET /budget/balances: the reader's balance with each adult they share costs with, the largest first. */
export const budgetBalancesResponseSchema = z.object({ balances: z.array(budgetBalanceSchema) });

/** A repayment between two adults (BUD-5), counting as neither spending nor income. */
export const budgetSettlementSchema = z.object({
  id: z.uuid(),
  fromMemberId: z.uuid(),
  toMemberId: z.uuid(),
  /** Minor units, above zero. */
  amount: minorAmountSchema,
  date: plainDateSchema,
  note: z.string().nullable(),
  /** The month it was for, or null for the whole balance, as a server from before repayments had months answers. */
  month: yearMonthSchema.nullable().default(null),
});

/** Body of POST /budget/settlements: who paid whom back, one of them the caller; `id` may be minted in the browser. */
export const newBudgetSettlementSchema = z.object({
  id: z.uuid().optional(),
  fromMemberId: z.uuid(),
  toMemberId: z.uuid(),
  amount: minorAmountSchema.min(1),
  date: plainDateSchema,
  note: z.string().trim().min(1).max(1000).nullable().default(null),
  /** The month it's for, whatever day it was paid; null, or left out, for the whole balance. */
  month: yearMonthSchema.nullable().default(null),
});

export type BudgetBalanceItem = z.infer<typeof budgetBalanceItemSchema>;
export type BudgetBalance = z.infer<typeof budgetBalanceSchema>;
export type BudgetBalancesResponse = z.infer<typeof budgetBalancesResponseSchema>;
export type BudgetSettlement = z.infer<typeof budgetSettlementSchema>;
export type NewBudgetSettlement = z.infer<typeof newBudgetSettlementSchema>;
export type NewBudgetSettlementBody = z.input<typeof newBudgetSettlementSchema>;
export type BudgetRepeatEntry = z.infer<typeof budgetRepeatEntrySchema>;
export type BudgetRepeat = z.infer<typeof budgetRepeatSchema>;
export type BudgetRepeatsResponse = z.infer<typeof budgetRepeatsResponseSchema>;
export type NewBudgetRepeat = z.infer<typeof newBudgetRepeatSchema>;
export type NewBudgetRepeatBody = z.input<typeof newBudgetRepeatSchema>;
export type BudgetRepeatPatch = z.infer<typeof budgetRepeatPatchSchema>;
