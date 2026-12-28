// route.ts: GET /api/v1/chores/approvals: the completions waiting for an adult's approval, oldest first.

import { getDb, listApprovals } from "@app/core";
import type { ChoreApproval } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** Lists the waiting completions, for the Chores screen's queue; a display's leave out chores kept off displays. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<ChoreApproval[]> => listApprovals(getDb(), principal),
});
