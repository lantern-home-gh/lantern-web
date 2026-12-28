// route.ts: GET and POST /api/v1/links: the household's links to other households, and accepting another's
// invitation.

import { acceptLinkInvitation, getDb, listLinks } from "@app/core";
import { linkAcceptSchema, type LinkAccept, type LinkView } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** Every link, the oldest first. Admins only (403 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: async ({ principal }): Promise<{ links: LinkView[] }> => ({
    links: await listLinks(getDb(), principal),
  }),
});

/**
 * Accepts the other household's invitation, linking the two. Admins only (403 otherwise); 422 `invalid_code` for text
 * that isn't a code, or `link_invitation_invalid` when the other household refuses it; 502 `link_unreachable`.
 * Network calls and side effects: as acceptLinkInvitation.
 */
export const POST = defineRoute<LinkAccept>({
  method: "POST",
  auth: "required",
  body: linkAcceptSchema,
  handler: async ({ principal, body }): Promise<{ link: LinkView }> => ({
    link: await acceptLinkInvitation(getDb(), principal, body.code),
  }),
});
