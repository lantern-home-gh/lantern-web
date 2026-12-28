// ai-imports.ts: AI imports on the wire: starting one with pasted text, an import as the review screen lists and opens
// it, and applying what the reviewer chose.

import * as z from "zod";
import { instantSchema } from "../temporal";
import { AI_ERROR_CODES } from "./ai";
import { budgetSplitSchema } from "./budget";
import {
  eventProposalSchema,
  listItemProposalSchema,
  MEAL_PROPOSAL_MAX,
  mealProposalSchema,
  proposalsSchema,
  spendingProposalSchema,
} from "./ai-proposals";

/** What an import reads: pasted text, a forwarded email, a PDF, or a photo of a paper schedule. */
export const AI_IMPORT_INPUTS = ["text", "email", "pdf", "image"] as const;

/** Where an import stands. */
export const AI_IMPORT_STATUSES = ["queued", "running", "ready", "failed", "applied"] as const;

/**
 * Why an import failed: the provider's code, `ai_off` when AI was turned off before it ran, or `unreadable_file` for a
 * PDF with no text in it (a scan) or a file that couldn't be read.
 */
export const aiImportErrorSchema = z.enum([...AI_ERROR_CODES, "ai_off", "unreadable_file"]);

/**
 * Why POST /ai/imports/file refused a file: larger than 10 MB, not a PDF or a JPEG, PNG, WebP, or GIF photo, or a
 * photo for a model that doesn't read images.
 */
export const AI_FILE_ERROR_CODES = [
  "file_too_large",
  "unsupported_file",
  "images_unsupported",
] as const;

export type AiFileError = (typeof AI_FILE_ERROR_CODES)[number];

export type AiImportError = z.infer<typeof aiImportErrorSchema>;

/** Body of POST /ai/imports: the text to read, up to about 30 pages' worth. */
export const aiImportBodySchema = z.object({ text: z.string().trim().min(1).max(100_000) });

export type AiImportBody = z.infer<typeof aiImportBodySchema>;

/** An import: a preview of what it read, where it stands, and its proposals once read. */
export const aiImportSchema = z.object({
  id: z.uuid(),
  inputType: z.enum(AI_IMPORT_INPUTS),
  /** The material's first 200 characters. */
  preview: z.string(),
  status: z.enum(AI_IMPORT_STATUSES),
  proposals: proposalsSchema.nullable(),
  errorCode: aiImportErrorSchema.nullable(),
  createdAt: instantSchema,
});

export type AiImport = z.infer<typeof aiImportSchema>;

/** Response of GET /ai/imports: the newest 50, newest first. */
export const aiImportsResponseSchema = z.object({ imports: z.array(aiImportSchema) });

export type AiImportsResponse = z.infer<typeof aiImportsResponseSchema>;

/** The path of GET /ai/imports/:id. */
export const aiImportParamsSchema = z.object({ id: z.uuid() });

/** A proposal's place in its import's proposals, which names it however the reviewer edits it. */
const indexSchema = z.int().min(0).max(999);

/** A split between adults, as a transaction's write takes it. */
type BudgetSplit = z.infer<typeof budgetSplitSchema>;

/**
 * A receipt's spending as the reviewer chose it: one category and any split (every client before #1774, and a
 * receipt in one category), or `parts`, each with its category, amount, and any split, adding up to the total.
 */
const appliedSpendingSchema = spendingProposalSchema
  .omit({ parts: true })
  .extend({
    index: indexSchema,
    categoryId: z.uuid().optional(),
    split: budgetSplitSchema.optional(),
    parts: z
      .array(
        z.object({
          categoryId: z.uuid(),
          amount: z.int().min(1),
          split: budgetSplitSchema.optional(),
        }),
      )
      .min(1)
      .max(10)
      .optional(),
  })
  .superRefine((spending, context) => {
    if (spending.parts === undefined) {
      if (spending.categoryId === undefined) {
        context.addIssue({
          code: "custom",
          message: "A receipt needs a category.",
          path: ["categoryId"],
        });
      }
      return;
    }
    const sum = spending.parts.reduce((total, part) => total + part.amount, 0);
    if (sum !== spending.amount) {
      context.addIssue({
        code: "custom",
        message: "A receipt's parts must add up to its total.",
        path: ["parts"],
      });
    }
  });

/**
 * Body of POST /ai/imports/:id/apply: the proposals the reviewer chose, as edited, each with its index in the import's
 * proposals. A list item needs its list and a meal its slot, which the reviewer chooses where the model couldn't.
 */
export const aiApplyBodySchema = z.object({
  events: z.array(eventProposalSchema.extend({ index: indexSchema })).max(200),
  listItems: z
    .array(listItemProposalSchema.extend({ index: indexSchema, listId: z.uuid() }))
    .max(200),
  // A meal entry's free text takes at most 120 characters; longer, the import could never be applied (#1365).
  meals: z
    .array(
      mealProposalSchema.extend({
        index: indexSchema,
        slotId: z.uuid(),
        text: z.string().trim().min(1).max(MEAL_PROPOSAL_MAX),
      }),
    )
    .max(200),
  // Spending from a receipt (BUD-8), with the categories and any splits the reviewer chose; none from older clients.
  spending: z.array(appliedSpendingSchema).max(20).default([]),
});

export type AiApplyBody = z.infer<typeof aiApplyBodySchema>;

/** A receipt's spending as the reviewer chose it. */
export type AppliedSpending = AiApplyBody["spending"][number];

/** One category's part of a receipt as the reviewer chose it: the category, the amount, and any split between adults. */
export interface AppliedPart {
  readonly categoryId: string;
  readonly amount: number;
  readonly split?: BudgetSplit;
}

/**
 * The parts a receipt's spending is applied as (#1774): its `parts`, or one from its `categoryId` and `split`, as a
 * receipt in one category, and every client before parts, sends it.
 *
 * @param spending - The spending as chosen, checked by {@link aiApplyBodySchema}.
 * @returns Its parts, at least one.
 */
export function appliedParts(spending: AppliedSpending): AppliedPart[] {
  if (spending.parts !== undefined && spending.parts.length > 0) return spending.parts;
  return [
    {
      // NOTE: the schema refuses spending with neither parts nor a category, so one is always here.
      categoryId: spending.categoryId ?? "",
      amount: spending.amount,
      ...(spending.split === undefined ? {} : { split: spending.split }),
    },
  ];
}

/** Response of POST /ai/imports/:id/apply: the import, applied, and how many of each were written. */
export const aiApplyResponseSchema = z.object({
  import: aiImportSchema,
  created: z.object({ events: z.int(), listItems: z.int(), meals: z.int(), spending: z.int() }),
});

export type AiApplyResponse = z.infer<typeof aiApplyResponseSchema>;
