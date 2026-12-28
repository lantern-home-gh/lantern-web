// route.ts: GET and POST /api/v1/meal-templates: the saved weeks, and saving a week's meals as one.

import { createTemplate, getDb, listTemplates } from "@app/core";
import { newMealTemplateSchema, type MealTemplate, type NewMealTemplate } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** The templates, by name. Every signed-in member and every display (401 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<MealTemplate[]> => listTemplates(getDb(), principal),
});

/**
 * Saves the shown meals of the week containing `fromWeek` and answers 201. For adults and admins, or a display with
 * an adult's PIN (403, or `pin_required` on a display); 400 for a bad body.
 */
export const POST = defineRoute<NewMealTemplate>({
  method: "POST",
  auth: "required",
  body: newMealTemplateSchema,
  handler: async ({ principal, body }) => json(await createTemplate(getDb(), principal, body), 201),
});
