// recipes.ts: mappers from the recipe table to the wire.

// The ingredients and steps columns are JSON written by this code, but read through their schemas all the same: a row
// that doesn't match (a bug, a manual edit, an older shape) degrades to its ingredients' text lines and no steps, with
// a warning, rather than failing the whole box.

import {
  amountOfContainers,
  ingredientSchema,
  mediaUrl,
  parseIngredientLine,
  recipeStepSchema,
  sourceHostOf,
  type Ingredient,
  type MemberRating,
  type Recipe,
  type RecipeCook,
  type RecipePhoto,
  type RecipeRating,
  type RecipeStep,
  type RecipeSummary,
} from "@app/shared";
import * as z from "zod";
import type { Prisma } from "../generated/prisma/client";
import { createLogger } from "../logger";
import { toInstant, toPlainDate } from "./dates";

/** A recipe row read with its photo, as every reader reads it. */
export type RecipeRow = Prisma.RecipeGetPayload<{ include: { photo: true } }>;

/** Read a recipe with this, so the mapper has its photo. */
export const RECIPE_INCLUDE = { photo: true } as const;

/** When a recipe was last made and on how many days: worked out when read (`meals/history.ts`), never stored. */
export type RecipeHistory = Pick<Recipe, "lastMadeOn" | "timesMade">;

/** The history of a recipe never made. */
export const NO_HISTORY: RecipeHistory = { lastMadeOn: null, timesMade: 0 };

const logger = createLogger("recipes");

/**
 * A recipe's ingredients, from their JSON column.
 *
 * @param row - The recipe row.
 * @returns The parsed ingredients, a line saved before products naming none (LST-10), and one counted in containers of
 *   a given size as its amount (`amountOfContainers`); when the column doesn't match, each entry's `text` parsed again,
 *   without its section or product, or none.
 */
export function readIngredients(row: Pick<RecipeRow, "id" | "ingredients">): Ingredient[] {
  const parsed = z.array(ingredientSchema).safeParse(row.ingredients);
  // Lines saved before #1098 kept a container's size in their note; they read as their amount, as new lines do.
  if (parsed.success) return parsed.data.map(amountOfContainers);
  logger.warn(
    { recipeId: row.id },
    "A recipe's ingredients don't match their schema; reading their text only.",
  );
  const entries: unknown[] = Array.isArray(row.ingredients) ? row.ingredients : [];
  return entries.flatMap((entry) => {
    const text = typeof entry === "string" ? entry : (entry as { text?: unknown } | null)?.text;
    return typeof text === "string" && text.trim() !== ""
      ? [parseIngredientLine(text.slice(0, 500))]
      : [];
  });
}

/**
 * A recipe's steps, from their JSON column.
 *
 * @param row - The recipe row.
 * @returns The steps; none when the column doesn't match.
 */
export function readSteps(row: Pick<RecipeRow, "id" | "steps">): RecipeStep[] {
  const parsed = z.array(recipeStepSchema).safeParse(row.steps);
  if (parsed.success) return parsed.data;
  logger.warn({ recipeId: row.id }, "A recipe's steps don't match their schema; showing none.");
  return [];
}

/**
 * A recipe's photo on the wire: its renditions' addresses, or none while it is hidden or deleted.
 *
 * @param photo - The linked photo row, if any.
 * @returns The photo, or null.
 */
export function toRecipePhoto(photo: RecipeRow["photo"]): RecipePhoto | null {
  if (photo === null || photo.hidden || photo.deletedAt !== null) return null;
  // Recipe photos are stored processed; a photo without a size isn't one yet.
  if (photo.width === null || photo.height === null) return null;
  return {
    id: photo.id,
    displayUrl: mediaUrl(photo.displayKey),
    thumbUrl: mediaUrl(photo.thumbKey),
    width: photo.width,
    height: photo.height,
  };
}

/**
 * A Made it row on the wire.
 *
 * @param row - The `recipe_cook` row.
 * @returns The entry.
 */
export function toRecipeCook(row: Prisma.RecipeCookGetPayload<object>): RecipeCook {
  return {
    id: row.id,
    date: toPlainDate(row.madeOn),
    note: row.note,
    memberId: row.memberId,
    createdAt: toInstant(row.createdAt),
  };
}

/**
 * A recipe row on the wire.
 *
 * @param row - The row, read with its photo.
 * @param history - When it was last made, and how often.
 * @param cooks - Its Made it log, newest first.
 * @param rating - The household's average, how many rated, and the reader's own (`summarizeRatings`).
 * @param ratings - Every active member's rating, in the members' order.
 * @returns The recipe.
 */
export function toRecipe(
  row: RecipeRow,
  history: RecipeHistory,
  cooks: readonly RecipeCook[],
  rating: RecipeRating,
  ratings: readonly MemberRating[],
): Recipe {
  return {
    id: row.id,
    title: row.title,
    sourceUrl: row.sourceUrl,
    sourceHost: sourceHostOf(row.sourceUrl),
    servings: row.servings,
    yieldText: row.yieldText,
    prepMinutes: row.prepMinutes,
    cookMinutes: row.cookMinutes,
    totalMinutes: row.totalMinutes,
    ingredients: readIngredients(row),
    steps: readSteps(row),
    tags: row.tags,
    favorite: row.favorite,
    ratingSummary: rating,
    ratings: [...ratings],
    ...history,
    cooks: [...cooks],
    notes: row.notes,
    photo: toRecipePhoto(row.photo),
    createdByMemberId: row.createdByMemberId,
    createdAt: toInstant(row.createdAt),
    updatedAt: toInstant(row.updatedAt),
  };
}

/**
 * A recipe row as the box lists it (also used by the meal planner, #244).
 *
 * @param row - The row, read with its photo.
 * @param history - When it was last made, and how often.
 * @param rating - The household's average, how many rated, and the reader's own (`summarizeRatings`).
 * @returns The summary, with its ingredients' names.
 */
export function toRecipeSummary(
  row: RecipeRow,
  history: RecipeHistory,
  rating: RecipeRating,
): RecipeSummary {
  return {
    id: row.id,
    title: row.title,
    sourceHost: sourceHostOf(row.sourceUrl),
    servings: row.servings,
    totalMinutes: row.totalMinutes,
    tags: row.tags,
    favorite: row.favorite,
    ratingSummary: rating,
    ...history,
    photo: toRecipePhoto(row.photo),
    ingredientNames: readIngredients(row)
      .map((ingredient) => ingredient.name)
      .filter((name) => name !== ""),
  };
}
