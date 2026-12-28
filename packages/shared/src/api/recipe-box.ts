// recipe-box.ts: importing a recipe box from Mealie or Tandoor: the services a box comes from, why reading one failed,
// and the routes that list a box's recipes and start and follow an import.

import * as z from "zod";
import { instantSchema } from "../temporal";

/** The services a recipe box is copied from. */
export const RECIPE_BOX_SERVICES = ["mealie", "tandoor"] as const;

export const recipeBoxServiceSchema = z.enum(RECIPE_BOX_SERVICES);

export type RecipeBoxService = z.infer<typeof recipeBoxServiceSchema>;

/**
 * Why reading a box failed: the service can't be reached (a network failure, a timeout, or a 5xx); it refused the
 * token; it has no such recipe; or it answered something Lantern can't read. An import's run can also end as
 * interrupted: the worker stopped part way, or something other than the service failed.
 */
export const RECIPE_BOX_ERROR_CODES = [
  "box_unreachable",
  "box_unauthorized",
  "box_not_found",
  "box_bad_response",
  "box_interrupted",
] as const;

export const recipeBoxErrorCodeSchema = z.enum(RECIPE_BOX_ERROR_CODES);

export type RecipeBoxErrorCode = z.infer<typeof recipeBoxErrorCodeSchema>;

/** Body of POST /recipe-box/recipes: a service, its address (no user name or password), and a token for it. */
export const recipeBoxConnectionSchema = z.object({
  service: recipeBoxServiceSchema,
  address: z
    .string()
    .trim()
    .max(2048)
    .pipe(
      z.url({ protocol: /^https?$/ }).refine(
        (value) => {
          const url = new URL(value);
          return url.username === "" && url.password === "";
        },
        { message: "No user name or password in the address." },
      ),
    ),
  token: z.string().trim().min(1).max(4096),
});

export type RecipeBoxConnection = z.infer<typeof recipeBoxConnectionSchema>;

/** A recipe in a box, to choose. */
export const boxRecipeSchema = z.object({ id: z.string(), title: z.string() });

export type BoxRecipeChoice = z.infer<typeof boxRecipeSchema>;

/** Response of POST /recipe-box/recipes: the box's recipes, which also shows the token works. */
export const boxRecipesResponseSchema = z.object({ recipes: z.array(boxRecipeSchema) });

/** Body of POST /recipe-box/imports: the connection, and the recipes chosen, or null for every one. */
export const recipeBoxImportStartSchema = recipeBoxConnectionSchema.extend({
  recipeIds: z.array(z.string().min(1).max(255)).min(1).max(5000).nullable(),
});

export type RecipeBoxImportStart = z.infer<typeof recipeBoxImportStartSchema>;

export const RECIPE_BOX_IMPORT_STATUSES = ["queued", "running", "done", "failed"] as const;

/** An import as Settings follows it: never its token. */
export const recipeBoxImportSchema = z.object({
  id: z.uuid(),
  service: recipeBoxServiceSchema,
  address: z.string(),
  status: z.enum(RECIPE_BOX_IMPORT_STATUSES),
  /** The recipes to read, once the run knows; 0 before. */
  total: z.int(),
  imported: z.int(),
  /** Imported before, from this box or from the same link. */
  skipped: z.int(),
  /** Couldn't be read or saved. */
  failed: z.int(),
  errorCode: recipeBoxErrorCodeSchema.nullable(),
  createdAt: instantSchema,
});

export type RecipeBoxImport = z.infer<typeof recipeBoxImportSchema>;

/** Response of GET /recipe-box/imports (the newest ten) and POST. */
export const recipeBoxImportsResponseSchema = z.object({ imports: z.array(recipeBoxImportSchema) });
export const recipeBoxImportResponseSchema = z.object({ import: recipeBoxImportSchema });
