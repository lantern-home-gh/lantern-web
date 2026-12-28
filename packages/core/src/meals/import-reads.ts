// import-reads.ts: what an import from a link read, kept 30 days, and the first save of its recipe compared with it, so
// a correction can be counted and reported.

// FB-5 (docs/decisions/2025-import-corrections.md). A row is kept as an import answers: in the transaction that saves
// an imported recipe, or by itself for a page with no recipe, whose manual entry is matched to it later by its link and
// who imported it. Each row is compared once, by the first save that changes the recipe's title, ingredients, or steps:
// the update that sets `checked_at` claims it, so two saves at once compare once.
import {
  Temporal,
  importCounts,
  importReadSchema,
  nowInstant,
  sectionedLines,
  type ImportCounts,
  type ImportRead,
} from "@app/shared";
import type { Prisma } from "../generated/prisma/client";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { readIngredients, readSteps } from "../db/recipes";
import { createLogger } from "../logger";

const logger = createLogger("import-reads");

/** How long what was read is kept: 30 days, in hours, as an instant counts them. */
export const KEEP_IMPORT_READS = { hours: 30 * 24 } as const;

/** What an import read, and from where, as the import knows it. */
export interface ImportReadInput {
  /** The link as the recipe keeps it (`normalizeSourceUrl`). */
  readonly link: string;
  /** Who imported it (`importLimitKey`). */
  readonly importer: string;
  readonly outcome: "imported" | "no_recipe";
  /** The recipe an `imported` answer saved. */
  readonly recipeId?: string;
  /** A post's caption, as it was read; none for a page with recipe data. */
  readonly caption: string | null;
  readonly read: ImportRead;
}

/**
 * Keeps what an import read.
 *
 * @param db - The database client, or the transaction saving the imported recipe.
 * @param input - The link, who imported it, the outcome, the recipe, the caption, and what was read.
 *
 * Side effects: writes a `recipe_import_read` row; logs and keeps nothing for what was read past its limits, which
 * never stops the import.
 */
export async function keepImportRead(db: Db | Tx, input: ImportReadInput): Promise<void> {
  const read = importReadSchema.safeParse(input.read);
  if (!read.success) {
    logger.warn({ outcome: input.outcome }, "What an import read is past its limits; not kept.");
    return;
  }
  await db.recipeImportRead.create({
    data: {
      link: input.link,
      importer: input.importer,
      outcome: input.outcome,
      recipeId: input.recipeId ?? null,
      caption: input.caption === null ? null : input.caption.slice(0, 5000),
      read: read.data,
    },
  });
}

/** A row compared, for whatever follows a correction. */
export interface CheckedImport {
  readonly id: string;
  readonly counts: ImportCounts;
}

/** A recipe row with what's compared. */
type SavedRecipe = Pick<
  Prisma.RecipeGetPayload<object>,
  "id" | "title" | "sourceUrl" | "ingredients" | "steps"
>;

/**
 * What a saved recipe holds of what's compared, as the editor shows it: the title, and the lines with their headings.
 * An imported recipe's own is what its import read, since the editor opens with it.
 *
 * @param row - The recipe row.
 * @returns Its title and lines.
 */
export function savedText(row: SavedRecipe) {
  return {
    title: row.title,
    ingredientLines: sectionedLines(readIngredients(row), (line) => line.text),
    steps: sectionedLines(readSteps(row), (step) => step.text),
  };
}

/**
 * Compares a recipe's save with what its import read, once: the recipe's own row, or for a manual entry the newest
 * unchecked `no_recipe` row its importer left for its link, which it then names.
 *
 * @param tx - The transaction that saved it.
 * @param row - The recipe as saved.
 * @param match - How to find its import: by the recipe, or for a new recipe by its link and who saved it.
 * @param now - Now; the real one by default.
 * @returns The row compared and its counts, or null when there's none from the last 30 days or it was compared before.
 *
 * Side effects: sets the row's `counts` and `checked_at`, and a manual entry's `recipe_id`.
 */
export async function checkImportedSave(
  tx: Tx,
  row: SavedRecipe,
  match: { readonly by: "recipe" } | { readonly by: "link"; readonly importer: string },
  now: Temporal.Instant = nowInstant(),
): Promise<CheckedImport | null> {
  const since = fromInstant(now.subtract(KEEP_IMPORT_READS));
  if (match.by === "link" && row.sourceUrl === null) return null;
  const candidate = await tx.recipeImportRead.findFirst({
    where:
      match.by === "recipe"
        ? { recipeId: row.id, checkedAt: null, createdAt: { gte: since } }
        : {
            link: row.sourceUrl ?? "",
            importer: match.importer,
            outcome: "no_recipe",
            recipeId: null,
            checkedAt: null,
            createdAt: { gte: since },
          },
    orderBy: { createdAt: "desc" },
  });
  if (candidate === null) return null;
  const read = importReadSchema.safeParse(candidate.read);
  if (!read.success) return null;
  const counts = importCounts(read.data, savedText(row));
  // Claimed by its unchecked state, so a save racing this one compares it once.
  const { count } = await tx.recipeImportRead.updateMany({
    where: { id: candidate.id, checkedAt: null },
    data: {
      counts,
      checkedAt: fromInstant(now),
      recipeId: row.id,
    },
  });
  return count === 1 ? { id: candidate.id, counts } : null;
}

/**
 * Removes what imports read over 30 days ago, compared or not.
 *
 * @param db - The database client.
 * @param now - Now.
 * @returns How many rows went.
 *
 * Side effects: deletes `recipe_import_read` rows.
 */
export async function purgeImportReads(db: Db, now: Temporal.Instant): Promise<number> {
  const { count } = await db.recipeImportRead.deleteMany({
    where: { createdAt: { lt: fromInstant(now.subtract(KEEP_IMPORT_READS)) } },
  });
  return count;
}
