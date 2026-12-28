// route.ts: GET and POST /api/v1/countdowns: the countdowns still to come, soonest first, and adding one.

import { createCountdown, getDb, listCountdowns } from "@app/core";
import { newCountdownSchema, type Countdown, type NewCountdown } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** The countdowns, each with its next date. Every signed-in member and every display may. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<Countdown[]> => listCountdowns(getDb(), principal),
});

/**
 * Adds a countdown and answers 201. For whoever may edit events (403 otherwise); 422 `past_date`, `unknown_event`,
 * `no_next_occurrence`, `unknown_member`, or `no_birthday`. Side effects: as createCountdown.
 */
export const POST = defineRoute<NewCountdown>({
  method: "POST",
  auth: "required",
  body: newCountdownSchema,
  handler: async ({ principal, body }) =>
    json(await createCountdown(getDb(), principal, body), 201),
});
