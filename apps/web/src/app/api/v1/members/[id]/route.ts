// route.ts: GET, PATCH, and DELETE /api/v1/members/:id: one member. DELETE deactivates; members are never deleted.

import { deactivateMember, getDb, getMember, updateMember } from "@app/core";
import { memberParamsSchema, memberUpdateSchema, type MemberUpdate } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

// Evaluated on every request, never prerendered at build time.
export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** One member. Every signed-in member and every display may; 404 for an unknown id. */
export const GET = defineRoute<undefined, undefined, Params>({
  method: "GET",
  auth: "required",
  params: memberParamsSchema,
  handler: ({ principal, params }) => getMember(getDb(), principal, params.id),
});

/**
 * Changes a member's fields and answers with the member. Admins only (403 `admin_only`); 404 for an unknown id;
 * 409 `last_admin` when the change would leave no admin who can sign in, `retry` when a concurrent change got in
 * first.
 */
export const PATCH = defineRoute<MemberUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: memberParamsSchema,
  body: memberUpdateSchema,
  handler: ({ principal, params, body }) => updateMember(getDb(), principal, params.id, body),
});

/** Deactivates a member and answers 204. Admins only; the same errors as PATCH with `active: false`. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: memberParamsSchema,
  handler: async ({ principal, params }) => {
    await deactivateMember(getDb(), principal, params.id);
    return noContent();
  },
});
