// route.ts: PUT and DELETE /api/v1/members/:id/login: an admin gives a member a login, resets it, or removes it. Public
// sign-up is off, so this is how everyone after the first admin gets an account.

import { getAuth, getDb, removeMemberLogin, setMemberLogin } from "@app/core";
import { memberLoginRequestSchema, memberParamsSchema, type MemberLoginRequest } from "@app/shared";
import { defineRoute } from "@/server/route";

// Evaluated on every request, never prerendered at build time.
export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/**
 * Creates the login, or resets its email and password (signing the member out everywhere), and answers with the
 * member. Admins only (403 `admin_only`); 404 for an unknown id; 409 `member_inactive` for a deactivated member or
 * `email_taken` for another login's email.
 */
export const PUT = defineRoute<MemberLoginRequest, undefined, Params>({
  method: "PUT",
  auth: "required",
  params: memberParamsSchema,
  body: memberLoginRequestSchema,
  handler: ({ principal, params, body }) =>
    setMemberLogin(getDb(), getAuth(), principal, params.id, body),
});

/**
 * Removes the login and answers with the member. Admins only; 404 for an unknown id; 409 `no_login` when there is
 * none, `last_admin` for the last admin who can sign in.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: memberParamsSchema,
  handler: ({ principal, params }) => removeMemberLogin(getDb(), principal, params.id),
});
