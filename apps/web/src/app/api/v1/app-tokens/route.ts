// route.ts: POST /api/v1/app-tokens: the mobile app signs in with a login's password and gets a token of its own.

import { createAppToken, getDb } from "@app/core";
import { appTokenRequestSchema, type AppTokenRequest } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Signs the app in and answers 201 with the token, shown this once. Public. 401 `invalid_credentials` for a wrong email
 * or password and `password_expired` for a generated password past its day; 403 `rate_limited` past 3 tries for an
 * email in 10 seconds self-hosted or five in 15 minutes hosted, and `password_change_required` for a generated password
 * still to be changed. Side effects: as createAppToken.
 */
export const POST = defineRoute<AppTokenRequest>({
  method: "POST",
  auth: "public",
  secretResponse: true,
  body: appTokenRequestSchema,
  handler: async ({ body }) => json(await createAppToken(getDb(), body), 201),
});
