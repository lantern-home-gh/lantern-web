// route.ts: GET and POST /api/v1/members: the household's members.

import { createMember, getDb, listMembers } from "@app/core";
import {
  membersQuerySchema,
  newMemberSchema,
  type Member,
  type MembersQuery,
  type NewMember,
} from "@app/shared";
import { defineRoute, json } from "@/server/route";

// Evaluated on every request, never prerendered at build time.
export const dynamic = "force-dynamic";

/**
 * Lists the members in display order; `?active=true` for the people on the display. Every signed-in member and every
 * display may; 401 without credentials, 403 for a login without an active member.
 */
export const GET = defineRoute<undefined, MembersQuery>({
  method: "GET",
  auth: "required",
  query: membersQuerySchema,
  handler: ({ principal, query }): Promise<Member[]> => listMembers(getDb(), principal, query),
});

/** Adds a member and answers 201 with them. Admins only (403 `admin_only`); 400 for a body the schema rejects. */
export const POST = defineRoute<NewMember>({
  method: "POST",
  auth: "required",
  body: newMemberSchema,
  handler: async ({ principal, body }) => json(await createMember(getDb(), principal, body), 201),
});
