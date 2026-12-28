// route.ts: POST /api/v1/setup/check: the setup wizard's check of its token, and of the admin's password, on the step
// where each was typed, before the one request that creates everything (POST /api/v1/setup).

import { checkSetup, getDb } from "@app/core";
import { setupCheckSchema, type SetupCheck } from "@app/shared";
import { defineRoute } from "@/server/route";

// Evaluated on every request, never prerendered at build time.
export const dynamic = "force-dynamic";

/**
 * Answers 204 when the token is right and the password, if sent, isn't a common one. 403 for a wrong token
 * (`setup_token_invalid`), 422 for a common password (`common_password`), 409 once setup has run (`setup_complete`),
 * 400 for a body the schema rejects. Public, as setup is: the token is the credential. Writes nothing.
 */
export const POST = defineRoute<SetupCheck>({
  method: "POST",
  auth: "public",
  body: setupCheckSchema,
  handler: async ({ body }) => {
    await checkSetup(getDb(), process.env, body);
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  },
});
