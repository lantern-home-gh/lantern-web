// route.ts: POST /api/v1/chores/:id/occurrences/:occurrence/skip: an occurrence of a chore skipped by an adult, settled
// with no points.

import { getDb, skipOccurrence } from "@app/core";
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
 * Skips the occurrence (its date, with its time for a chore that has them) and answers with its `skipped` completion;
 * skipped already, the same. Adults and admins, or a display after an adult's PIN; a member's chore is skipped in
 * `memberId`'s name where several have it, anyone's in the caller's. 403 for a child or a display without a PIN; 404
 * for no such occurrence; 409 `already_done` once it was done; 422 `not_yet`, `member_required`, `not_assignee`, or
 * `unknown_member`. `/undo` takes a skip away.
 */
export const POST = defineRoute<OccurrenceWrite, undefined, Params>({
  method: "POST",
  auth: "required",
  params: occurrenceParamsSchema,
  body: occurrenceWriteSchema,
  handler: ({ principal, params, body }): Promise<ChoreCompletionResult> =>
    skipOccurrence(getDb(), principal, params.id, params.occurrence, body.memberId),
});
