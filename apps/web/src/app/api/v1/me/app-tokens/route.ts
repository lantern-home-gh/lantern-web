// route.ts: GET /api/v1/me/app-tokens: the signed-in person's own app sign-ins, for More.

import { getDb, listOwnAppTokens } from "@app/core";
import type { AppTokensResponse } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** Lists the person's unrevoked app sign-ins, newest first, never their tokens. 401 without credentials, 403 for a display. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: async ({ principal }): Promise<AppTokensResponse> => ({
    tokens: await listOwnAppTokens(getDb(), principal),
  }),
});
