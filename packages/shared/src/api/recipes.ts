// recipes.ts: the recipe box on the wire: a recipe with its parsed ingredients, steps, and photo; the summary the box
// lists; and the bodies that make and change one.

// Ingredients are sent as lines and always parsed by the server (#221), so every client gets the same quantities.

import * as z from "zod";
import { ingredientSchema } from "../recipes/ingredients";
import { instantSchema, plainDateSchema } from "../temporal";

/** A step: its text, and the section it belongs to ("For the sauce"), if any. */
export const recipeStepSchema = z.object({
  text: z.string().trim().min(1).max(5000),
  section: z.string().trim().min(1).max(200).optional(),
});

export type RecipeStep = z.infer<typeof recipeStepSchema>;

/** A recipe's photo: its renditions' same-origin addresses (GET /media/:key) and the display rendition's size. */
export const recipePhotoSchema = z.object({
  id: z.uuid(),
  displayUrl: z.string(),
  thumbUrl: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export type RecipePhoto = z.infer<typeof recipePhotoSchema>;

/** One member's rating of a recipe: one to five stars (MEAL-3). */
export const ratingStarsSchema = z.number().int().min(1).max(5);

/**
 * A recipe's rating as every reader sees it (MEAL-3, #1804): the household's average, to one decimal, over the active
 * members who rated it (null while none has), how many that is, and the reader's own stars (null for a display, or
 * while they haven't rated it).
 */
export const recipeRatingSchema = z.object({
  average: z.number().min(1).max(5).nullable(),
  count: z.number().int().nonnegative(),
  mine: ratingStarsSchema.nullable(),
});

export type RecipeRating = z.infer<typeof recipeRatingSchema>;

/** One active member's rating, in a recipe's own read. */
export const memberRatingSchema = z.object({ memberId: z.uuid(), stars: ratingStarsSchema });

export type MemberRating = z.infer<typeof memberRatingSchema>;

/** Body of PUT /recipes/:id/rating: the signed-in member's own stars. */
export const recipeRatingBodySchema = z.object({ stars: ratingStarsSchema });

export type RecipeRatingBody = z.infer<typeof recipeRatingBodySchema>;

/** A day the recipe was made, from Made it on the recipe (#343), with the note it was given and who recorded it. */
export const recipeCookSchema = z.object({
  id: z.uuid(),
  date: plainDateSchema,
  note: z.string().nullable(),
  memberId: z.uuid().nullable(),
  createdAt: instantSchema,
});

export type RecipeCook = z.infer<typeof recipeCookSchema>;

/** A recipe. */
export const recipeSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  sourceUrl: z.string().nullable(),
  /** The source's host without `www.`, for "from example.com"; null without a link. */
  sourceHost: z.string().nullable(),
  servings: z.number().int().min(1).max(100),
  yieldText: z.string().nullable(),
  prepMinutes: z.number().int().nonnegative().nullable(),
  cookMinutes: z.number().int().nonnegative().nullable(),
  totalMinutes: z.number().int().nonnegative().nullable(),
  ingredients: z.array(ingredientSchema),
  steps: z.array(recipeStepSchema),
  tags: z.array(z.string()),
  favorite: z.boolean(),
  /** The household's average, how many rated, and the reader's own stars (MEAL-3, #1804). */
  ratingSummary: recipeRatingSchema,
  /** Every active member's own rating, in the members' order. */
  ratings: z.array(memberRatingSchema),
  /**
   * The last day it was made, from the meal plan's past days and Made it, a day counting once (#343); null if never.
   */
  lastMadeOn: plainDateSchema.nullable(),
  /** How many days it was made, counted the same way. */
  timesMade: z.number().int().nonnegative(),
  /** The Made it log, newest first. */
  cooks: z.array(recipeCookSchema),
  notes: z.string().nullable(),
  photo: recipePhotoSchema.nullable(),
  createdByMemberId: z.uuid().nullable(),
  createdAt: instantSchema,
  updatedAt: instantSchema,
});

export type Recipe = z.infer<typeof recipeSchema>;

/** A recipe as the box lists it, with its ingredients' names for searching. */
export const recipeSummarySchema = recipeSchema
  .pick({
    id: true,
    title: true,
    sourceHost: true,
    servings: true,
    totalMinutes: true,
    tags: true,
    favorite: true,
    ratingSummary: true,
    lastMadeOn: true,
    timesMade: true,
    photo: true,
  })
  .extend({ ingredientNames: z.array(z.string()) });

export type RecipeSummary = z.infer<typeof recipeSummarySchema>;

/** Response of GET /recipes: favourites first, then by title. */
export const recipesResponseSchema = z.array(recipeSummarySchema);

const minutesSchema = z.number().int().min(0).max(10_080).nullable();

/** The fields a recipe is written with; required and defaulted in a new recipe, all optional in a change. */
const recipeFields = z.object({
  title: z.string().trim().min(1).max(200),
  /** An http(s) link; tracking parameters and the fragment are removed by the server. */
  sourceUrl: z
    .url({ protocol: /^https?$/ })
    .max(2048)
    .nullable(),
  servings: z.number().int().min(1).max(100),
  yieldText: z.string().trim().max(100).nullable(),
  prepMinutes: minutesSchema,
  cookMinutes: minutesSchema,
  totalMinutes: minutesSchema,
  /** One line per ingredient, as written; a line like "For the sauce:" starts a section. */
  ingredientLines: z.array(z.string().max(500)).max(200),
  steps: z.array(recipeStepSchema).max(200),
  /** Lowercased and made unique by the server. */
  tags: z.array(z.string().trim().min(1).max(30)).max(8),
  favorite: z.boolean(),
  notes: z.string().max(5000).nullable(),
});

/**
 * Refuses a `rating` in a recipe's body, new or changed: it's each member's own since #1804, written through PUT
 * /recipes/:id/rating. PATCH took an older bundle's stars for one release (#1843) until #1845.
 */
const noRating = { rating: z.never().optional() };

/**
 * Body of POST /recipes: a title at least; an optional client-chosen id (UUIDv7) for offline creates, and the photo
 * uploaded for it (POST /recipes/photos), its cover.
 */
export const newRecipeSchema = recipeFields.partial().extend({
  id: z.uuid().optional(),
  title: recipeFields.shape.title,
  photoId: z.uuid().nullable().optional(),
  ...noRating,
});

export type NewRecipe = z.infer<typeof newRecipeSchema>;

/**
 * Body of PATCH /recipes/:id: only the fields to change; a null `sourceUrl` clears the link, a `photoId` puts a photo
 * uploaded for it (POST /recipes/photos) in place of its photo, and a null one removes the photo.
 */
export const recipeUpdateSchema = recipeFields.partial().extend({
  photoId: z.uuid().nullable().optional(),
  ...noRating,
});

export type RecipeUpdate = z.infer<typeof recipeUpdateSchema>;

/** Path parameters of /recipes/:id. */
export const recipeParamsSchema = z.object({ id: z.uuid() });

/**
 * Body of POST /recipes/:id/cooks, Made it (#343): the day, today in the household's zone unless given, and an
 * optional note; an empty note is none.
 */
export const newRecipeCookSchema = z.object({
  date: plainDateSchema.optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

export type NewRecipeCook = z.infer<typeof newRecipeCookSchema>;

/** Path parameters of /recipes/:id/cooks/:cookId. */
export const recipeCookParamsSchema = z.object({ id: z.uuid(), cookId: z.uuid() });

/** Query parameters that only track where a click came from. */
const TRACKING = [/^utm_/i, /^fbclid$/i, /^gclid$/i, /^mc_/i];

/**
 * A recipe link without tracking: `utm_*`, `fbclid`, `gclid`, and `mc_*` parameters and the fragment removed.
 *
 * @param url - An absolute http(s) URL.
 * @returns The URL, otherwise as given.
 */
export function normalizeSourceUrl(url: string): string {
  const parsed = new URL(url);
  for (const name of [...parsed.searchParams.keys()]) {
    if (TRACKING.some((pattern) => pattern.test(name))) parsed.searchParams.delete(name);
  }
  parsed.hash = "";
  return parsed.href;
}

/**
 * A link's host as people say it: the hostname, lowercase, without a leading `www.` and never with the port (E2E
 * serves recipes from a random port, which would change the host on every run).
 *
 * @param url - The link, or null.
 * @returns The host, or null without a link or for one that doesn't parse.
 */
export function sourceHostOf(url: string | null): string | null {
  if (url === null) return null;
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}
