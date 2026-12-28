// route.ts: POST /api/v1/chores/:id/occurrences/:occurrence/undo: an occurrence's completion undone, its
// points taken back.

import { undoOccurrence, getDb } from "@app/core";
import {
  occurrenceParamsSchema,
  occurrenceWriteSchema,
  type ChoreCompletionResult,
  type OccurrenceWrite,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
  occurrence: string;
}

/**
 * Undoes the occurrence's completion, appending a reversal of the points it earned, and answers with no completion;
 * not done, the same. As for completing: `memberId` picks whose copy where several assignees each have their own.
 */
export const POST = defineRoute<OccurrenceWrite, undefined, Params>({
  method: "POST",
  auth: "required",
  params: occurrenceParamsSchema,
  body: occurrenceWriteSchema,
  handler: ({ principal, params, body }): Promise<ChoreCompletionResult> =>
    undoOccurrence(getDb(), principal, params.id, params.occurrence, body.memberId),
});
