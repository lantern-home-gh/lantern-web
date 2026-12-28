// route.ts: POST /api/v1/setup: first-run setup. Creates the household, the admin and their login, and the other
// members, then signs the admin in, so the wizard lands in the app without a second step.

import { completeSetup, getAuth, getDb } from "@app/core";
import { setupRequestSchema, type SetupRequest } from "@app/shared";
import { defineRoute } from "@/server/route";

// Evaluated on every request, never prerendered at build time.
export const dynamic = "force-dynamic";

/**
 * Runs setup and answers 201 with what was created, plus the admin's session cookie. 403 for a wrong token
 * (`setup_token_invalid`), 409 once setup has run (`setup_complete`) or when the email is taken, 400 for a body the
 * schema rejects. Public: there is nobody to be signed in yet; the token is the credential.
 */
export const POST = defineRoute<SetupRequest>({
  method: "POST",
  auth: "public",
  body: setupRequestSchema,
  handler: async ({ request, body }) => {
    const auth = getAuth();
    const result = await completeSetup(getDb(), auth, process.env, body);
    // The same sign-in the login form does, server-side: Better Auth returns the Set-Cookie headers, and the request
    // headers give it the client address and user agent for the session row.
    const { headers } = await auth.api.signInEmail({
      body: { email: body.admin.email, password: body.admin.password },
      headers: request.headers,
      returnHeaders: true,
    });
    const response = Response.json(result, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
    for (const cookie of headers.getSetCookie()) response.headers.append("Set-Cookie", cookie);
    return response;
  },
});
