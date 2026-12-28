// route.ts: PATCH and DELETE /api/v1/meal-templates/:id: renaming or refilling a template, and deleting it.

import { deleteTemplate, getDb, updateTemplate } from "@app/core";
import {
  mealTemplateParamsSchema,
  mealTemplateUpdateSchema,
  type MealTemplate,
  type MealTemplateUpdate,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Renames a template, or keeps the week containing `fromWeek` instead. For adults and admins, or a display with an
 * adult's PIN; 404 for an unknown template; 400 for a bad body.
 */
export const PATCH = defineRoute<MealTemplateUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: mealTemplateParamsSchema,
  body: mealTemplateUpdateSchema,
  handler: ({ principal, params, body }): Promise<MealTemplate> =>
    updateTemplate(getDb(), principal, params.id, body),
});

/** Deletes a template and answers 204. For whoever may delete records (403 otherwise); 404 for an unknown one. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: mealTemplateParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteTemplate(getDb(), principal, params.id);
    return new Response(null, { status: 204 });
  },
});
