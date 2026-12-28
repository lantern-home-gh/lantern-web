// budget-imports.ts: a bank statement's import on the wire: the accounts an adult imports into with their column
// mappings, the lines chosen from a file, and the past imports with what each added.

import * as z from "zod";
import { STATEMENT_MAX_ROWS } from "../budget/csv";
import { statementMappingSchema } from "../budget/statement";
import { instantSchema, plainDateSchema } from "../temporal";
import { budgetSplitSchema, MAX_ENTRY_PARTS, minorAmountSchema } from "./budget";
import { budgetMerchantFilingSchema, budgetMerchantSplitSchema } from "./budget-merchants";

/**
 * A bank account an adult imports statements from, with the column mapping its files were read by (BUD-7); the
 * mapping is null when this version can't read the one stored, so the screen asks for the columns again.
 */
export const budgetAccountSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  mapping: statementMappingSchema.nullable(),
});

/** A statement file imported into an account: what it added, what it skipped as imported before, and if undone. */
export const budgetImportSchema = z.object({
  id: z.uuid(),
  accountId: z.uuid(),
  fileName: z.string(),
  added: z.int().min(0),
  skipped: z.int().min(0),
  createdAt: instantSchema,
  undoneAt: instantSchema.nullable(),
});

/** GET /budget/imports: the caller's accounts by name, and their imports, newest first. */
export const budgetImportsResponseSchema = z.object({
  accounts: z.array(budgetAccountSchema),
  imports: z.array(budgetImportSchema),
});

/** A line chosen from the file, as the preview read it and the person filed it. */
export const budgetImportLineSchema = z.object({
  date: plainDateSchema,
  /**
   * Minor units as the statement signs them: money in positive, money out negative, never zero. The server turns it
   * into the transaction's direction by the category's kind: spending positive under an expense category.
   */
  amount: minorAmountSchema.refine((amount) => amount !== 0, "A transaction moves some money"),
  payee: z.string().trim().min(1).max(200).nullable(),
  note: z.string().trim().min(1).max(1000).nullable(),
  /** Its place among the identical lines before it in the whole file (`lineOccurrences`), chosen or not. */
  occurrence: z.int().min(0).max(STATEMENT_MAX_ROWS),
  categoryId: z.uuid(),
  /** Each adult's part of the transaction's total, in the transaction's direction, as POST /budget/entries takes it. */
  split: budgetSplitSchema.optional(),
  /** The merchant the line is with (BUD-9), as the check matched it; null for none. */
  merchantId: z.uuid().nullable().default(null),
  /**
   * The line in several categories (BUD-9), its merchant's proportions: each part's amount signed as the statement
   * signs the line's, adding up to it, all of one kind, each with its split in the transaction's direction. `categoryId`
   * is then the first part's, and the line's own `split` is left out.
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
    .max(MAX_ENTRY_PARTS)
    .optional(),
  /** True when the person confirmed or picked the merchant for this payee, which keeps its text as an alias (#1829). */
  learnAlias: z.boolean().optional(),
});

/**
 * Body of POST /budget/imports: the account (one of the caller's, or a new one by name), the mapping the file was read
 * by, which the account keeps, the file's name, and the lines chosen.
 */
export const newBudgetImportSchema = z.object({
  account: z.union([
    z.object({ id: z.uuid() }),
    z.object({ name: z.string().trim().min(1).max(60) }),
  ]),
  mapping: statementMappingSchema,
  fileName: z.string().trim().min(1).max(255),
  lines: z.array(budgetImportLineSchema).min(1).max(STATEMENT_MAX_ROWS),
});

/** POST /budget/imports' answer: the import and the account as it now is. */
export const budgetImportResultSchema = z.object({
  import: budgetImportSchema,
  account: budgetAccountSchema,
});

/** A line checked before importing: what identifies it, and its place among the identical lines in its file. */
const checkLineSchema = budgetImportLineSchema.pick({
  date: true,
  amount: true,
  payee: true,
  note: true,
  occurrence: true,
});

/** Body of POST /budget/imports/check: the account the file goes into (null for a new one), and its lines. */
export const budgetImportCheckSchema = z.object({
  accountId: z.uuid().nullable(),
  lines: z.array(checkLineSchema).min(1).max(STATEMENT_MAX_ROWS),
});

/** A transaction already entered another way that a line may be: typed, a repeat's copy, or a receipt. */
export const budgetSimilarEntrySchema = z.object({
  id: z.uuid(),
  date: plainDateSchema,
  amount: minorAmountSchema,
  payee: z.string().nullable(),
});

/** POST /budget/imports/check's answer, a result per line in the same order. */
export const budgetImportCheckResponseSchema = z.object({
  lines: z.array(
    z.object({
      /** Imported into the account before, deleted since or not: importing it adds nothing. */
      imported: z.boolean(),
      similar: budgetSimilarEntrySchema.nullable(),
      /**
       * The merchant the line's payee or note names (BUD-9), matched or only suggested, for a line not imported before.
       */
      merchant: budgetMerchantFilingSchema.nullable(),
      /** With no merchant matched or suggested, a new merchant's name from the payee; null otherwise. */
      newName: z.string().nullable().optional(),
      /**
       * The same merchant as payee rules were answered (#1246), for the bundles from before merchants: its category and
       * the importer's split, null without a category. Optional, and gone in a later release.
       */
      rule: z
        .object({
          id: z.uuid(),
          categoryId: z.uuid(),
          split: budgetMerchantSplitSchema.nullable(),
        })
        .nullable()
        .optional(),
    }),
  ),
});

export type BudgetAccount = z.infer<typeof budgetAccountSchema>;
export type BudgetImport = z.infer<typeof budgetImportSchema>;
export type BudgetImportsResponse = z.infer<typeof budgetImportsResponseSchema>;
export type BudgetImportLine = z.infer<typeof budgetImportLineSchema>;
export type NewBudgetImport = z.infer<typeof newBudgetImportSchema>;
export type NewBudgetImportBody = z.input<typeof newBudgetImportSchema>;
export type BudgetImportResult = z.infer<typeof budgetImportResultSchema>;
export type BudgetImportCheck = z.infer<typeof budgetImportCheckSchema>;
export type BudgetImportCheckBody = z.input<typeof budgetImportCheckSchema>;
export type BudgetSimilarEntry = z.infer<typeof budgetSimilarEntrySchema>;
export type BudgetImportCheckResponse = z.infer<typeof budgetImportCheckResponseSchema>;
