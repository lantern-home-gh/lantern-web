// ratings.ts: each member's own rating of a recipe, and the household's average, worked out when read from active
// members' ratings; setting and clearing one's own.

// MEAL-3 (#1804, docs/decisions/1804-member-ratings.md). A deactivated member's ratings are kept and left out, so they
// count again once the member is back.

import type { MemberRating, RecipeRating } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { ForbiddenError, NotFoundError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/** A recipe no active member has rated. */
export const NO_RATING: RecipeRating = { average: null, count: 0, mine: null };

/** One stored rating, as {@link summarizeRatings} reads it. */
export interface StoredRating {
  readonly memberId: string;
  readonly stars: number;
}

/**
 * A recipe's rating from its active members' stars: the average to one decimal, how many rated, and the reader's own.
 *
 * @param ratings - The recipe's ratings by active members.
 * @param readerId - The reader's member id, or null for a display or a login without a member.
 * @returns The rating; {@link NO_RATING}'s values with none.
 */
export function summarizeRatings(
  ratings: readonly StoredRating[],
  readerId: string | null,
): RecipeRating {
  if (ratings.length === 0) return NO_RATING;
  const total = ratings.reduce((sum, rating) => sum + rating.stars, 0);
  const mine =
    readerId === null ? undefined : ratings.find((rating) => rating.memberId === readerId);
  return {
    average: Math.round((total / ratings.length) * 10) / 10,
    count: ratings.length,
    mine: mine?.stars ?? null,
  };
}

/**
 * The member a principal rates as: a signed-in member's own login. A display rates for nobody, even with a PIN, since
 * a rating is one person's taste and an elevation is someone standing at the kitchen screen; the contributor reads
 * no recipes (`records.read`).
 *
 * @param principal - Who asks.
 * @returns Their member id.
 * @throws ForbiddenError for a display, a login without a member, or the contributor.
 */
function raterOf(principal: Principal): string {
  if (principal.kind !== "user" || principal.memberId === null) {
    throw new ForbiddenError("Only a signed-in member rates a recipe, as their own.");
  }
  authorize(principal, "records.read");
  return principal.memberId;
}

/**
 * The reader's member id for `mine`: a signed-in member's; null for a display, elevated or not, which never rates.
 *
 * @param principal - Who reads.
 * @returns The member id, or null.
 */
export function readerOf(principal: Principal): string | null {
  return principal.kind === "user" ? principal.memberId : null;
}

/**
 * The active members' ratings of some recipes, or of all, in one query however many there are.
 *
 * @param db - The database client or a transaction.
 * @param recipeIds - The recipes, or "all".
 * @returns Each rated recipe's ratings, in the members' order; a recipe with none has no entry.
 */
export async function activeRatings(
  db: Db | Tx,
  recipeIds: readonly string[] | "all",
): Promise<Map<string, MemberRating[]>> {
  const rows = await db.recipeRating.findMany({
    where: {
      member: { active: true },
      ...(recipeIds === "all" ? {} : { recipeId: { in: [...recipeIds] } }),
    },
    select: { recipeId: true, memberId: true, stars: true },
    orderBy: [{ member: { sortOrder: "asc" } }, { memberId: "asc" }],
  });
  const byRecipe = new Map<string, MemberRating[]>();
  for (const row of rows) {
    const list = byRecipe.get(row.recipeId) ?? [];
    list.push({ memberId: row.memberId, stars: row.stars });
    byRecipe.set(row.recipeId, list);
  }
  return byRecipe;
}

/**
 * Sets or clears the signed-in member's own rating of a recipe. Setting the stars it already has, or clearing a rating
 * that isn't there, writes nothing and announces nothing, so a replay changes nothing.
 *
 * @param db - The database client.
 * @param principal - A signed-in member who reads the household's records.
 * @param recipeId - The recipe.
 * @param stars - One to five, or null to clear.
 * @throws ForbiddenError for a display (with a PIN too), a login without a member, or the contributor;
 *   NotFoundError for an unknown or deleted recipe.
 *
 * Side effects: writes or deletes a `recipe_rating` row and publishes a `recipe` notice when it changes; not audited,
 * as the household's rating wasn't.
 */
export async function setOwnRating(
  db: Db,
  principal: Principal,
  recipeId: string,
  stars: number | null,
): Promise<void> {
  const memberId = raterOf(principal);
  await db.$transaction(async (tx) => {
    const recipe = await tx.recipe.findUnique({
      where: { id: recipeId },
      select: { deletedAt: true },
    });
    if (recipe?.deletedAt !== null) throw new NotFoundError("There is no such recipe.");
    const key = { recipeId_memberId: { recipeId, memberId } };
    const before = await tx.recipeRating.findUnique({ where: key, select: { stars: true } });
    if ((before?.stars ?? null) === stars) return;
    // deleteMany, not delete: a clear racing another clear of the same rating finds no row and changes nothing,
    // rather than failing as a missing record.
    if (stars === null) await tx.recipeRating.deleteMany({ where: { recipeId, memberId } });
    else {
      await tx.recipeRating.upsert({
        where: key,
        create: { recipeId, memberId, stars },
        update: { stars },
      });
    }
    await publishChange(tx, ["recipe"], [recipeId]);
  });
}
