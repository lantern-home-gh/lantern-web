// route.ts: PUT /api/v1/me/password: the signed-in person changes their own password.

import { changeOwnPassword, getDb } from "@app/core";
import { ownPasswordSchema, type OwnPassword } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Changes the password and answers 204; this browser stays signed in and the person's others are signed out. 401
 * without credentials, 403 for a display and `rate_limited` past 3 tries in 10 seconds self-hosted or five in 15
 * minutes hosted, 400 for a new password outside 8 to 128 characters, 422 `wrong_password` for a wrong current one.
 * Side effects: as changeOwnPassword.
 */
export const PUT = defineRoute<OwnPassword>({
  method: "PUT",
  auth: "required",
  body: ownPasswordSchema,
  handler: async ({ principal, body, request }) => {
    await changeOwnPassword(getDb(), principal, request.headers, body);
    return noContent();
  },
});
