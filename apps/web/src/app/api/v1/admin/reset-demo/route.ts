// route.ts: POST /api/v1/admin/reset-demo: an admin outside production queues "reset to demo" for the worker, which
// empties the database and seeds the demo household again. In production the route doesn't exist (404).

import {
  NotFoundError,
  RESET_DEMO_QUEUE,
  authorize,
  bucketToReset,
  getAppEnv,
  getDb,
} from "@app/core";
import type { ResetDemoResponse } from "@app/shared";
import { enqueue } from "@/server/jobs";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Queues the reset and answers 202; the worker does the work, logs the new admin password, and signs everyone out.
 *
 * @throws NotFoundError in production; ForbiddenError for anyone but an admin; as `bucketToReset`, with nothing queued,
 *   when the storage bucket isn't known to be this household's.
 * Network calls: to the storage bucket, where one is set.
 * Side effects: queues a `reset-demo` job (the reset is audited when it runs, in the new database).
 */
export const POST = defineRoute({
  method: "POST",
  auth: "required",
  handler: async ({ principal }): Promise<Response> => {
    // Checked before authorization, so production answers 404 to everyone: the route doesn't exist there.
    if (getAppEnv() === "prod") throw new NotFoundError("Not found.");
    authorize(principal, "settings.manage");
    await bucketToReset(getDb());
    await enqueue(RESET_DEMO_QUEUE, {
      requestedBy: {
        userId: principal.kind === "user" ? principal.userId : null,
        memberId: "memberId" in principal ? principal.memberId : null,
      },
    });
    const body: ResetDemoResponse = { queued: true };
    return Response.json(body, { status: 202 });
  },
});
