// recipes.ts: the recipe box: reading, adding by hand, changing, and deleting recipes.

// Ingredient lines are always parsed here (#221) and given their products, tags kept lowercase and unique, and links
// stripped of tracking, so every client stores the same thing (docs/decisions/241-recipes.md, 429-recipe-products.md).

import {
  categorize,
  nowInstant,
  normalizeSourceUrl,
  parseIngredientLines,
  type Ingredient,
  type NewRecipe,
  type Recipe,
  type RecipeSummary,
  type RecipeUpdate,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { readCommitted } from "../db/transaction";
import {
  NO_HISTORY,
  RECIPE_INCLUDE,
  toRecipe,
  toRecipeSummary,
  type RecipeRow,
} from "../db/recipes";
import { ConflictError, NotFoundError } from "../errors";
import type { Prisma } from "../generated/prisma/client";
import { authorize } from "../permissions";
import { actingMemberId, type Principal } from "../principal";
import { findOrCreateNamed } from "../products/named";
import { householdToday, recipeHistories, recipeHistoryAndLog } from "./history";
import { checkImportedSave, type CheckedImport } from "./import-reads";
import { queueHouseholdReport } from "./import-reports";
import { importLimitKey } from "./limit-key";
import { activeRatings, readerOf, summarizeRatings } from "./ratings";
import { claimRecipePhoto } from "./recipe-photos";

/** What a client is told when a save met a product edit at once, repeatedly, and has to be sent again. */
export const RECIPE_RETRY = "The products this recipe names changed just now; try again.";

/**
 * Tags as the box keeps them: trimmed, lowercase, each once, in the order given.
 *
 * @param tags - The tags as sent.
 * @returns The tags.
 */
function normalizeTags(tags: readonly string[]): string[] {
  return [
    ...new Set(tags.map((tag) => tag.trim().toLocaleLowerCase()).filter((tag) => tag !== "")),
  ];
}

/**
 * Lines sent, parsed and each given its products (LST-10), found or made as adding them to the grocery list would, a
 * new one in the aisle the starter map gives it (LST-2). A line naming several things the rules are sure of, or a name
 * already split (LST-12), links every part, `productId` being the first; a comma list the parser read as a name and a
 * note ("salt, pepper, and paprika") takes the whole list as its name, without the note. A line that names nothing
 * readable has none.
 * Concurrency: the products are locked for share in id order, and made in key order (`findOrCreateProducts`), before
 * the recipe's row is written, as an item write takes its product first; so a merge, delete, or split of one waits for
 * this save to commit and then rewrites its lines too, and one that went first is seen, the lines finding the product
 * kept or a new one.
 *
 * @param tx - The transaction, at read committed.
 * @param lines - The lines as written.
 * @returns The ingredients.
 *
 * Side effects: may write `product` and `product_key`.
 */
async function linkedIngredients(tx: Tx, lines: readonly string[]): Promise<Ingredient[]> {
  const ingredients = parseIngredientLines(lines);
  if (ingredients.length === 0) return ingredients;
  const products = await findOrCreateNamed(
    tx,
    ingredients.map((line) => ({ text: line.text, category: categorize(line.text) })),
  );
  return ingredients.map((line) => {
    const found = products.get(line.text);
    const productId = found?.parts[0]?.id ?? null;
    if (found === undefined || found.parts.length < 2) return { ...line, productId };
    return {
      ...line,
      // A list that ran on into the note is the line's name, and the note was only its rest, so it isn't shown twice.
      ...(found.listed === null ? {} : { name: found.listed.slice(0, 200), note: null }),
      productId,
      productIds: found.parts.map((part) => part.id),
      either: found.joiner === "or",
    };
  });
}

/**
 * The notices a recipe write publishes: the recipe's, and the products' when its lines name any, since the save may
 * have made one, which the Products page lists.
 *
 * @param ingredients - The lines written.
 * @returns The entities.
 */
function noticesFor(ingredients: readonly Ingredient[]): ("recipe" | "product")[] {
  return ingredients.some((line) => line.productId !== null) ? ["recipe", "product"] : ["recipe"];
}

/**
 * The columns a body sets, normalized: tags normalized, the link stripped of tracking. Ingredient lines are
 * {@link linkedIngredients}'s.
 *
 * @param input - The fields sent.
 * @returns The columns, only for the fields that were sent.
 */
function columns(input: RecipeUpdate): Prisma.RecipeUncheckedUpdateInput {
  return {
    ...(input.title === undefined ? {} : { title: input.title }),
    ...(input.sourceUrl === undefined
      ? {}
      : { sourceUrl: input.sourceUrl === null ? null : normalizeSourceUrl(input.sourceUrl) }),
    ...(input.servings === undefined ? {} : { servings: input.servings }),
    ...(input.yieldText === undefined ? {} : { yieldText: input.yieldText }),
    ...(input.prepMinutes === undefined ? {} : { prepMinutes: input.prepMinutes }),
    ...(input.cookMinutes === undefined ? {} : { cookMinutes: input.cookMinutes }),
    ...(input.totalMinutes === undefined ? {} : { totalMinutes: input.totalMinutes }),
    ...(input.steps === undefined ? {} : { steps: input.steps }),
    ...(input.tags === undefined ? {} : { tags: normalizeTags(input.tags) }),
    ...(input.favorite === undefined ? {} : { favorite: input.favorite }),
    ...(input.notes === undefined ? {} : { notes: input.notes }),
    // Only removing here: a photo the body names is claimed first (`claimRecipePhoto`). Its files are pruned later
    // (#258).
    ...(input.photoId === null ? { photoId: null } : {}),
  };
}

/**
 * The live recipes, favourites first, then by title, each with when it was last made and its rating: a fixed number
 * of queries for the whole box, whatever its size.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display.
 * @returns Their summaries.
 * @throws ForbiddenError.
 */
export async function listRecipes(db: Db, principal: Principal): Promise<RecipeSummary[]> {
  authorize(principal, "records.read");
  const rows = await db.recipe.findMany({
    where: { deletedAt: null },
    include: RECIPE_INCLUDE,
    orderBy: [{ favorite: "desc" }, { title: "asc" }, { id: "asc" }],
  });
  const histories = await recipeHistories(db, "all", await householdToday(db));
  const ratings = await activeRatings(db, "all");
  const reader = readerOf(principal);
  return rows.map((row) =>
    toRecipeSummary(
      row,
      histories.get(row.id) ?? NO_HISTORY,
      summarizeRatings(ratings.get(row.id) ?? [], reader),
    ),
  );
}

/**
 * A recipe as the box lists it, with when it was last made and its rating, for answers about one recipe (an import
 * that finds it already in the box).
 *
 * @param db - The database client.
 * @param principal - Who reads it, for their own rating.
 * @param row - The recipe, read with {@link RECIPE_INCLUDE}.
 * @returns Its summary.
 */
export async function recipeSummary(
  db: Db,
  principal: Principal,
  row: RecipeRow,
): Promise<RecipeSummary> {
  const histories = await recipeHistories(db, [row.id], await householdToday(db));
  const ratings = await activeRatings(db, [row.id]);
  return toRecipeSummary(
    row,
    histories.get(row.id) ?? NO_HISTORY,
    summarizeRatings(ratings.get(row.id) ?? [], readerOf(principal)),
  );
}

/**
 * One recipe's history, Made it log, and ratings, as its own read carries them.
 *
 * @param db - The database client or a transaction.
 * @param principal - Who reads it, for their own rating.
 * @param row - The recipe, read with {@link RECIPE_INCLUDE}.
 * @param today - The household's today.
 * @returns The recipe on the wire.
 */
async function fullRecipe(
  db: Db | Tx,
  principal: Principal,
  row: RecipeRow,
  today: Awaited<ReturnType<typeof householdToday>>,
): Promise<Recipe> {
  const { history, cooks } = await recipeHistoryAndLog(db, row.id, today);
  const ratings = (await activeRatings(db, [row.id])).get(row.id) ?? [];
  return toRecipe(row, history, cooks, summarizeRatings(ratings, readerOf(principal)), ratings);
}

/**
 * One recipe, with when it was last made, its Made it log, and every active member's rating.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display.
 * @param id - The recipe.
 * @returns It.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted recipe.
 */
export async function getRecipe(db: Db, principal: Principal, id: string): Promise<Recipe> {
  authorize(principal, "records.read");
  const row = await db.recipe.findUnique({ where: { id }, include: RECIPE_INCLUDE });
  // A missing row has no deletedAt of null, so this covers missing and deleted.
  if (row?.deletedAt !== null) throw new NotFoundError("There is no such recipe.");
  return fullRecipe(db, principal, row, await householdToday(db));
}

/**
 * Adds a recipe by hand (or, in #243, from an import's draft).
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param input - The recipe; its ingredient lines are parsed here and given their products, and its `photoId` names a
 *   photo uploaded for it (POST /recipes/photos).
 * @returns The recipe.
 * @throws ForbiddenError; ConflictError `exists` for an id already used (a replay comes back from the Idempotency-Key
 *   before this runs), or `retry` after repeated deadlocks with product edits; ValidationFailedError `unknown_photo`
 *   for a photo it can't have (`claimRecipePhoto`).
 *
 * Side effects: writes `recipe` and `audit_log`, and may write `recipe_rating`, `product`, and `product_key`;
 * publishes `recipe` and `product` notices. A recipe with a link its person imported in the last 30 days without a
 * recipe found is compared with what that import read (FB-5, `checkImportedSave`), and a correction queued for the
 * household's report while Help improve recipe import is on (`queueHouseholdReport`).
 */
export async function createRecipe(
  db: Db,
  principal: Principal,
  input: NewRecipe,
): Promise<Recipe> {
  authorize(principal, "activities.write");
  const { recipe, checked } = await readCommitted(db, RECIPE_RETRY, async (tx) => {
    const saved = await insertRecipe(tx, principal, input, {
      action: "recipe.create",
      photoId: null,
    });
    let compared: CheckedImport | null = null;
    if (saved.sourceUrl !== null) {
      const row = await tx.recipe.findUniqueOrThrow({ where: { id: saved.id } });
      compared = await checkImportedSave(tx, row, {
        by: "link",
        importer: importLimitKey(principal),
      });
    }
    return { recipe: saved, checked: compared };
  });
  // Once the save has committed, so a report never names a recipe that wasn't saved.
  await queueHouseholdReport(db, checked);
  return recipe;
}

/**
 * Writes a new recipe in a transaction at read committed: the path `createRecipe` and an import share, without
 * authorizing (the caller has).
 *
 * @param tx - The transaction.
 * @param principal - Who adds it, for "added by" and the audit.
 * @param input - The recipe; its ingredient lines are parsed here and given their products.
 * @param extra - The audit action, and the photo an import stored.
 * @param extra.action - `recipe.create` or `recipe.import`.
 * @param extra.photoId - The photo an import stored, or null for none, or for the uploaded one `input` names.
 * @param extra.ai - Whether the AI read it from a caption (AI-6).
 * @param extra.rating - A recipe box import's rating, kept as the importing member's own (MEAL-3).
 * @returns The recipe.
 * @throws ConflictError `exists` for an id already used; ValidationFailedError `unknown_photo` for an uploaded photo
 *   it can't have.
 *
 * Side effects: writes `recipe` and `audit_log`, and may write `product` and `product_key`; publishes `recipe` and
 * `product` notices.
 */
export async function insertRecipe(
  tx: Tx,
  principal: Principal,
  input: NewRecipe,
  extra: {
    readonly action: "recipe.create" | "recipe.import";
    readonly photoId: string | null;
    /** A recipe the AI read from a caption (AI-6), marked so in the audit log. */
    readonly ai?: boolean;
    /**
     * The rating a recipe box import brings (MEAL-3), kept as the importing member's own, since it was their box
     * (docs/decisions/1804-member-ratings.md); none for a recipe added any other way, or by a principal without a
     * member.
     */
    readonly rating?: number | null;
  },
): Promise<Recipe> {
  if (
    input.id !== undefined &&
    (await tx.recipe.findUnique({ where: { id: input.id } })) !== null
  ) {
    throw new ConflictError("A recipe with this id already exists.", "exists");
  }
  const ingredients = await linkedIngredients(tx, input.ingredientLines ?? []);
  // A photo uploaded in the editor, after the products' locks as on a change; an import's own photo is already its own.
  const photoId =
    extra.photoId ??
    (input.photoId === undefined || input.photoId === null
      ? null
      : await claimRecipePhoto(tx, input.photoId, null));
  const row = await tx.recipe.create({
    include: RECIPE_INCLUDE,
    data: {
      ...(columns(input) as Prisma.RecipeUncheckedCreateInput),
      ingredients,
      ...(input.id === undefined ? {} : { id: input.id }),
      title: input.title,
      // Four is what most recipes serve; an import that finds the real number sends it.
      servings: input.servings ?? 4,
      photoId,
      createdByMemberId: actingMemberId(principal),
    },
  });
  await recordAudit(tx, {
    principal,
    action: extra.action,
    entity: "recipe",
    entityId: row.id,
    diff: {
      title: row.title,
      ...(row.sourceUrl === null ? {} : { sourceUrl: row.sourceUrl }),
      ...(extra.ai === true ? { ai: true } : {}),
    },
  });
  const rater = actingMemberId(principal);
  const ratings =
    extra.rating === undefined || extra.rating === null || rater === null
      ? []
      : [{ memberId: rater, stars: extra.rating }];
  if (ratings.length > 0) {
    await tx.recipeRating.createMany({
      data: ratings.map((rating) => ({ recipeId: row.id, ...rating })),
    });
  }
  await publishChange(tx, noticesFor(ingredients), [row.id]);
  // New, so never made.
  return toRecipe(row, NO_HISTORY, [], summarizeRatings(ratings, readerOf(principal)), ratings);
}

/**
 * Changes a recipe: only the fields sent. New ingredient lines are parsed again and given their products; a link is
 * normalized as on create. Stars are each member's own, set through PUT /recipes/:id/rating (`setOwnRating`).
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN.
 * @param id - The recipe.
 * @param patch - The fields to change; a `photoId` puts an uploaded photo in place of the recipe's, and null removes it.
 * @returns The recipe afterwards.
 * @throws ForbiddenError without `activities.write`; NotFoundError for an unknown or deleted recipe; ConflictError
 *   `retry` after repeated deadlocks with product edits; ValidationFailedError `unknown_photo` for a photo it can't
 *   have (`claimRecipePhoto`).
 *
 * Side effects: writes `recipe` and `audit_log`; may write `product` and `product_key`; publishes `recipe` and
 *   `product` notices. The first change to an imported recipe's title, ingredients, or steps within 30 days is compared
 *   with what its import read (FB-5, `checkImportedSave`), and a correction queued for the household's report while
 *   Help improve recipe import is on (`queueHouseholdReport`).
 */
export async function updateRecipe(
  db: Db,
  principal: Principal,
  id: string,
  patch: RecipeUpdate,
): Promise<Recipe> {
  authorize(principal, "activities.write");
  const today = await householdToday(db);
  const { recipe, checked } = await readCommitted(db, RECIPE_RETRY, async (tx) => {
    const before = await tx.recipe.findUnique({ where: { id } });
    if (before?.deletedAt !== null) throw new NotFoundError("There is no such recipe.");
    // Lock order: the products before the recipe's row (`linkedIngredients`).
    const ingredients =
      patch.ingredientLines === undefined
        ? undefined
        : await linkedIngredients(tx, patch.ingredientLines);
    // Then an uploaded photo's row, before the recipe's; the photo it replaces goes with the purge.
    const photoId =
      typeof patch.photoId === "string" ? await claimRecipePhoto(tx, patch.photoId, id) : undefined;
    const row = await tx.recipe.update({
      where: { id },
      data: {
        ...columns(patch),
        ...(ingredients === undefined ? {} : { ingredients }),
        ...(photoId === undefined ? {} : { photoId }),
      },
      include: RECIPE_INCLUDE,
    });
    await recordAudit(tx, {
      principal,
      action: "recipe.update",
      entity: "recipe",
      entityId: id,
      diff: { fields: Object.keys(patch) },
    });
    // Only a change to what an import reads: a favourite or a note says nothing about how it was read.
    const compared =
      patch.title !== undefined || patch.ingredientLines !== undefined || patch.steps !== undefined
        ? await checkImportedSave(tx, row, { by: "recipe" })
        : null;
    await publishChange(tx, noticesFor(ingredients ?? []), [id]);
    return { recipe: await fullRecipe(tx, principal, row, today), checked: compared };
  });
  await queueHouseholdReport(db, checked);
  return recipe;
}

/**
 * Deletes a recipe. Soft: meal entries that name it keep their history.
 *
 * @param db - The database client.
 * @param principal - Whoever may delete records (`records.delete`).
 * @param id - The recipe.
 * @throws ForbiddenError; NotFoundError for an unknown or already deleted recipe.
 *
 * Side effects: writes `recipe` and `audit_log`; publishes a `recipe` notice.
 */
export async function deleteRecipe(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "records.delete");
  await db.$transaction(async (tx) => {
    const before = await tx.recipe.findUnique({ where: { id } });
    if (before?.deletedAt !== null) throw new NotFoundError("There is no such recipe.");
    await tx.recipe.update({
      where: { id },
      data: { deletedAt: fromInstant(nowInstant()) },
    });
    await recordAudit(tx, {
      principal,
      action: "recipe.delete",
      entity: "recipe",
      entityId: id,
      diff: { title: before.title },
    });
    await publishChange(tx, ["recipe"], [id]);
  });
}
