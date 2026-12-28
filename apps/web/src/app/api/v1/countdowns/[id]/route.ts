// route.ts: PATCH and DELETE /api/v1/countdowns/:id: one countdown's title, emoji, target, members, and whether
// displays show it, and its removal.

import { deleteCountdown, getDb, updateCountdown } from "@app/core";
import { countdownParamsSchema, countdownUpdateSchema, type CountdownUpdate } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Changes a countdown. For whoever may edit events; 404 for an unknown one; 422 as for POST. */
export const PATCH = defineRoute<CountdownUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: countdownParamsSchema,
  body: countdownUpdateSchema,
  handler: ({ principal, params, body }) => updateCountdown(getDb(), principal, params.id, body),
});

/** Removes a countdown and answers 204. For whoever may edit events; 404 for an unknown one. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: countdownParamsSchema,
  handler: async ({ principal, params }) => {
    await deleteCountdown(getDb(), principal, params.id);
    return noContent();
  },
});
