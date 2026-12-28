// route.ts: POST /api/v1/chores/:id/occurrences/:occurrence/complete: an occurrence of a chore done, credited
// to a member, with its points.

import { completeOccurrence, getDb } from "@app/core";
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
 * Completes the occurrence (its date, with its time for a chore that has them) and answers with the completion; done
 * already, the same. A member their own, an adult anyone's, a display anyone's, credited to `memberId` (needed for
 * anyone's chore on a display). 403 for a child completing another's; 404 for no such occurrence; 409 `already_done`
 * for anyone's chore someone else did; 422 `not_yet`, `member_required`, or `not_assignee`.
 */
export const POST = defineRoute<OccurrenceWrite, undefined, Params>({
  method: "POST",
  auth: "required",
  params: occurrenceParamsSchema,
  body: occurrenceWriteSchema,
  handler: ({ principal, params, body }): Promise<ChoreCompletionResult> =>
    completeOccurrence(getDb(), principal, params.id, params.occurrence, body.memberId),
});
