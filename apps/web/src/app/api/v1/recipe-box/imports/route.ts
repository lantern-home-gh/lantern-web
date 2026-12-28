// route.ts: GET and POST /api/v1/recipe-box/imports: the newest recipe box imports with their progress, and starting
// one.

import { getDb, listBoxImports, startBoxImport } from "@app/core";
import {
  recipeBoxImportStartSchema,
  type RecipeBoxImport,
  type RecipeBoxImportStart,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The newest ten imports. Admins only (403 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: async ({ principal }): Promise<{ imports: RecipeBoxImport[] }> => ({
    imports: await listBoxImports(getDb(), principal),
  }),
});

/**
 * Starts an import, which the worker runs. Admins only (403 otherwise). Side effects: as startBoxImport.
 */
export const POST = defineRoute<RecipeBoxImportStart>({
  method: "POST",
  auth: "required",
  body: recipeBoxImportStartSchema,
  handler: async ({ principal, body }): Promise<{ import: RecipeBoxImport }> => ({
    import: await startBoxImport(getDb(), principal, body),
  }),
});
