// route.ts: GET /api/v1/setup/status: whether first-run setup has run, and where the setup token is if not. Public: the
// wizard asks before anyone can sign in, and the answer gives nothing away.

import { getDb, getSetupStatus } from "@app/core";
import type { SetupStatus } from "@app/shared";
import { defineRoute } from "@/server/route";

// Evaluated on every request, never prerendered at build time.
export const dynamic = "force-dynamic";

/** Answers with the setup status. */
export const GET = defineRoute({
  method: "GET",
  auth: "public",
  handler: (): Promise<SetupStatus> => getSetupStatus(getDb(), process.env),
});
