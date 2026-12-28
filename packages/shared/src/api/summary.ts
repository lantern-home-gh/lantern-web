// summary.ts: GET /api/v1/me/summary: the little a phone's Home Screen widgets show, in one small read.

import * as z from "zod";
import { plainDateSchema } from "../temporal";
import { clockTimeSchema } from "./devices";
import { eventWhenSchema, occurrenceSchema } from "./events";
import { memberColorSchema } from "./members";

/** How many of each a summary holds: a widget shows a few lines, never a list. */
export const SUMMARY_LIMITS = { agenda: 5, chores: 3, grocery: 3 } as const;

export const summarySchema = z.object({
  /** The household's today. */
  date: plainDateSchema,
  /** Today's events not over yet, everyone's, in start order: no meals or to-dos, as Home's agenda. */
  agenda: z.array(
    z.object({
      title: z.string(),
      when: eventWhenSchema,
      color: memberColorSchema,
      /** A birthday's title is the member's name, which the widget words. */
      source: occurrenceSchema.shape.source,
    }),
  ),
  /** The signed-in member's chores today, with anyone's they did: how many, how many settled, the next unsettled. */
  chores: z.object({
    due: z.int().nonnegative(),
    done: z.int().nonnegative(),
    next: z.array(
      z.object({
        title: z.string(),
        emoji: z.string().nullable(),
        time: clockTimeSchema.nullable(),
      }),
    ),
  }),
  /** The default Grocery list: its unchecked count and the first few names; zero without one. */
  grocery: z.object({ unchecked: z.int().nonnegative(), next: z.array(z.string()) }),
});

export type Summary = z.infer<typeof summarySchema>;
