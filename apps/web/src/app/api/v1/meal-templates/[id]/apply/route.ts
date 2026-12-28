// route.ts: POST /api/v1/meal-templates/:id/apply: adds a template's meals to a week, beside what is there.

import { applyTemplate, getDb } from "@app/core";
import {
  mealTemplateParamsSchema,
  targetWeekSchema,
  type CopyResult,
  type TargetWeek,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Answers `{ added, skipped }`: meals already there, or naming a slot gone or hidden or a recipe deleted since, are
 * left out. For adults and admins, or a display with an adult's PIN; 404 for an unknown template.
 */
export const POST = defineRoute<TargetWeek, undefined, Params>({
  method: "POST",
  auth: "required",
  params: mealTemplateParamsSchema,
  body: targetWeekSchema,
  handler: ({ principal, params, body }): Promise<CopyResult> =>
    applyTemplate(getDb(), principal, params.id, body.week),
});
