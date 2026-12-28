// route.ts: GET /api/v1/updates: the running version and the latest release the worker's update check read, for admins.
// Read from the worker's answer; nothing here calls Gitea.

import { getDb, getUpdateStatus } from "@app/core";
import type { UpdateStatus } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The update check's status. Admins only (403 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<UpdateStatus> =>
    // next.config.ts inlines the version at build time, as /healthz reads it; it isn't in the runtime environment.
    getUpdateStatus(getDb(), principal, { version: process.env.APP_VERSION ?? "dev" }),
});
