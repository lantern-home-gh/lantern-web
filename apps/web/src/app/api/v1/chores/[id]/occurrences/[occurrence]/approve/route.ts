// route.ts: POST /api/v1/chores/:id/occurrences/:occurrence/approve: a completion that waited for an adult approved,
// its points credited.

import { approveOccurrence, getDb } from "@app/core";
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
 * Approves the occurrence's waiting completion and answers with it; approved already, the same. `memberId` picks whose
 * copy where several assignees each have their own. A decline is `/undo`.
 */
export const POST = defineRoute<OccurrenceWrite, undefined, Params>({
  method: "POST",
  auth: "required",
  params: occurrenceParamsSchema,
  body: occurrenceWriteSchema,
  handler: ({ principal, params, body }): Promise<ChoreCompletionResult> =>
    approveOccurrence(getDb(), principal, params.id, params.occurrence, body.memberId),
});
