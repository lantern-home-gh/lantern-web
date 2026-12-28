// budget-merchants.ts: the household's merchants on the wire: who a transaction was with, the payee texts that
// name them, their standing category proportions, and the reader's own split for each.

// docs/decisions/1826-merchants.md. A merchant's name, proportions, and typed patterns are every adult's to see; an
// alias learned from a payee only its teacher's; and nothing here says whether or how much anyone spent there.

import * as z from "zod";
import { MAX_BUDGET_VIEWERS } from "./budget";

/** How an alias matches a payee: its normalized text exactly, its words anywhere, or a regular expression (RE2). */
export const BUDGET_ALIAS_KINDS = ["exact", "contains", "regex"] as const;

/** The basis points a merchant's proportions add up to: 100%. */
export const MERCHANT_SHARE_TOTAL = 10_000;

/** The most categories one merchant's proportions spread over. */
export const MAX_MERCHANT_PARTS = 12;

/** The most patterns typed for one merchant. */
export const MAX_MERCHANT_PATTERNS = 20;

/**
 * An adult's own split for a merchant, as a share of whatever a bill's amount is (BUD-4): equally between them and the
 * others, or each other adult's percentage, the adult taking the rest. The shape payee rules kept (#1246), which the
 * browser works out for each bill's total.
 */
export const budgetMerchantSplitSchema = z
  .object({
    mode: z.enum(["equal", "percent"]),
    others: z
      .array(
        z.object({
          memberId: z.uuid(),
          /** For `percent`: this adult's share, to two decimals. */
          percent: z.number().min(0).max(100).optional(),
        }),
      )
      .min(1)
      .max(MAX_BUDGET_VIEWERS),
  })
  .refine(
    (split) =>
      split.mode === "equal" ||
      split.others.reduce((total, other) => total + (other.percent ?? 0), 0) <= 100,
    "The others' percentages come to more than 100",
  );

/** One of a merchant's aliases as the reader sees it; a learned one only if they taught it. */
export const budgetMerchantAliasSchema = z.object({
  id: z.uuid(),
  kind: z.enum(BUDGET_ALIAS_KINDS),
  pattern: z.string(),
  /** Kept from a payee someone confirmed or picked the merchant for, rather than typed. */
  learned: z.boolean(),
});

/** A merchant's standing proportion for one category, in basis points. */
export const budgetMerchantPartSchema = z.object({
  categoryId: z.uuid(),
  share: z.int().min(1).max(MERCHANT_SHARE_TOTAL),
});

/** A merchant. */
export const budgetMerchantSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  archived: z.boolean(),
  aliases: z.array(budgetMerchantAliasSchema),
  /** Largest first; none when it only groups and the person chooses the category. */
  parts: z.array(budgetMerchantPartSchema),
  /** The reader's own split for it, null for none. */
  split: budgetMerchantSplitSchema.nullable(),
});

/** GET /budget/merchants: the household's merchants, archived ones too, by name. */
export const budgetMerchantsResponseSchema = z.object({
  merchants: z.array(budgetMerchantSchema),
});

const nameSchema = z.string().trim().min(1).max(80);

/** A pattern typed for a merchant. */
export const budgetMerchantPatternSchema = z.object({
  kind: z.enum(BUDGET_ALIAS_KINDS),
  pattern: z.string().trim().min(1).max(200),
});

/** Body of POST /budget/merchants: its name, and optionally its patterns, proportions, and the caller's split. */
export const newBudgetMerchantSchema = z.object({
  name: nameSchema,
  patterns: z.array(budgetMerchantPatternSchema).max(MAX_MERCHANT_PATTERNS).default([]),
  parts: z.array(budgetMerchantPartSchema).max(MAX_MERCHANT_PARTS).default([]),
  split: budgetMerchantSplitSchema.nullable().default(null),
});

/**
 * Body of PATCH /budget/merchants/:id: a new name, archived or brought back, its typed patterns replaced (learned
 * aliases stay), or its proportions replaced.
 */
export const budgetMerchantPatchSchema = z
  .object({
    name: nameSchema,
    archived: z.boolean(),
    patterns: z.array(budgetMerchantPatternSchema).max(MAX_MERCHANT_PATTERNS),
    parts: z.array(budgetMerchantPartSchema).max(MAX_MERCHANT_PARTS),
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: "Nothing to change" });

/** Body of PUT /budget/merchants/:id/split: the caller's own split for it, null for none. */
export const budgetMerchantSplitBodySchema = z.object({
  split: budgetMerchantSplitSchema.nullable(),
});

/** A pair of merchants marked not the same (#1830), the lower id first. */
export const budgetMerchantPairSchema = z.object({ merchantAId: z.uuid(), merchantBId: z.uuid() });

/** GET /budget/merchants/pairs: every pair marked not the same. */
export const budgetMerchantPairsResponseSchema = z.object({
  pairs: z.array(budgetMerchantPairSchema),
});

/** Body of POST /budget/merchants/pairs: two merchants that aren't the same. */
export const budgetMerchantNotSameSchema = z.object({
  merchantIds: z.tuple([z.uuid(), z.uuid()]),
});

/** Body of POST /budget/merchants/:id/merge: the merchant it's merged into, which is kept. */
export const budgetMerchantMergeSchema = z.object({ into: z.uuid() });

/**
 * A merchant as the import check answers it for a line: matched by an alias, which files the line without asking, or
 * suggested by a resemblance, which waits to be confirmed (#1829). `categoryId` is its largest proportion's, null when
 * it has none; `parts` all its proportions; `split` the importer's own.
 */
export const budgetMerchantFilingSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** Optional: a server from before suggestions answered aliases alone, which readers take it as. */
  how: z.enum(["alias", "suggested"]).optional(),
  categoryId: z.uuid().nullable(),
  /** Optional, as `how`; none read as no proportions. */
  parts: z.array(budgetMerchantPartSchema).optional(),
  split: budgetMerchantSplitSchema.nullable(),
});

/** Why a merchant's proportions can't be kept. */
export type ProportionsProblem = "shares_total" | "repeated_category" | "mixed_kinds";

/**
 * What's wrong with a merchant's proportions, if anything: none at all is fine (the merchant only groups); otherwise
 * each category once, all of one kind, adding up to 10,000 basis points.
 *
 * @param parts - The proportions.
 * @param kindOf - Each category's kind, income or expense.
 * @returns The problem, or null.
 */
export function proportionsProblem(
  parts: readonly { readonly categoryId: string; readonly share: number }[],
  kindOf: (categoryId: string) => string | undefined,
): ProportionsProblem | null {
  if (parts.length === 0) return null;
  if (new Set(parts.map((part) => part.categoryId)).size !== parts.length) {
    return "repeated_category";
  }
  if (new Set(parts.map((part) => kindOf(part.categoryId))).size !== 1) return "mixed_kinds";
  const total = parts.reduce((sum, part) => sum + part.share, 0);
  return total === MERCHANT_SHARE_TOTAL ? null : "shares_total";
}

/**
 * The category a merchant files a single-category transaction under: its largest proportion's, the first of equals.
 *
 * @param parts - Its proportions, any order.
 * @returns The category, or null for a merchant without proportions.
 */
export function largestPart(
  parts: readonly { readonly categoryId: string; readonly share: number }[],
): string | null {
  let best: { readonly categoryId: string; readonly share: number } | null = null;
  for (const part of parts) if (best === null || part.share > best.share) best = part;
  return best?.categoryId ?? null;
}

export type BudgetAliasKind = (typeof BUDGET_ALIAS_KINDS)[number];
export type BudgetMerchantSplit = z.infer<typeof budgetMerchantSplitSchema>;
export type BudgetMerchantAlias = z.infer<typeof budgetMerchantAliasSchema>;
export type BudgetMerchantPart = z.infer<typeof budgetMerchantPartSchema>;
export type BudgetMerchant = z.infer<typeof budgetMerchantSchema>;
export type BudgetMerchantsResponse = z.infer<typeof budgetMerchantsResponseSchema>;
export type BudgetMerchantPattern = z.infer<typeof budgetMerchantPatternSchema>;
export type NewBudgetMerchant = z.infer<typeof newBudgetMerchantSchema>;
export type NewBudgetMerchantBody = z.input<typeof newBudgetMerchantSchema>;
export type BudgetMerchantPatch = z.infer<typeof budgetMerchantPatchSchema>;
export type BudgetMerchantFiling = z.infer<typeof budgetMerchantFilingSchema>;
export type BudgetMerchantPair = z.infer<typeof budgetMerchantPairSchema>;
export type BudgetMerchantPairsResponse = z.infer<typeof budgetMerchantPairsResponseSchema>;
