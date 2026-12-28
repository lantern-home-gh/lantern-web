// route.ts: POST /api/v1/meal-plan/repeat: copies the week before's meals into a week, beside what is there.

import { getDb, repeatLastWeek } from "@app/core";
import { targetWeekSchema, type CopyResult, type TargetWeek } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Answers `{ added, skipped }`; pressing twice adds nothing the second time. For adults and admins, or a display with
 * an adult's PIN (403, or `pin_required` on a display); 400 for a bad body.
 */
export const POST = defineRoute<TargetWeek>({
  method: "POST",
  auth: "required",
  body: targetWeekSchema,
  handler: ({ principal, body }): Promise<CopyResult> =>
    repeatLastWeek(getDb(), principal, body.week),
});
