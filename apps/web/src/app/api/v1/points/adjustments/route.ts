// route.ts: POST /api/v1/points/adjustments: an adult's bonus or penalty, with a note.

import { adjustPoints, getDb } from "@app/core";
import { pointsAdjustmentSchema, type PointsAdjustment } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Appends a bonus (above zero) or a penalty (below) and answers 201 with the entry. For adults and admins, or a display
 * with an adult's PIN (403 `forbidden` for a child and the contributor, `pin_required` on a display); 404 for an
 * unknown member; 400 for a bad body.
 */
export const POST = defineRoute<PointsAdjustment>({
  method: "POST",
  auth: "required",
  body: pointsAdjustmentSchema,
  handler: async ({ principal, body }) => json(await adjustPoints(getDb(), principal, body), 201),
});
