// route.ts: GET and POST /api/v1/habits: the household's habits, and adding one.

import { createHabit, getDb, listHabits } from "@app/core";
import { newHabitSchema, type Habit, type NewHabit } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The live habits, oldest first, paused ones too, each with its progress and streak today. Every member but the
 * contributor, and every display.
 */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<Habit[]> => listHabits(getDb(), principal),
});

/**
 * Adds a habit and answers 201. For adults and admins, or a display with an adult's PIN (403 otherwise); 409 `exists`
 * for an id already used; 422 `unknown_member`; 400 for a bad body.
 */
export const POST = defineRoute<NewHabit>({
  method: "POST",
  auth: "required",
  body: newHabitSchema,
  handler: async ({ principal, body }) => json(await createHabit(getDb(), principal, body), 201),
});
