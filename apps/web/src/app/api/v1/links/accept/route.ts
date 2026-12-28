// route.ts: POST /api/v1/links/accept: the handshake another household's server sends when its admin accepts this
// household's invitation; public, since the invitation's secret is what proves it.

import { getDb, receiveLinkHandshake } from "@app/core";
import { linkHandshakeSchema, type LinkHandshake, type LinkHandshakeAnswer } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Keeps the other side of the link and answers with this side. Public; 401 `link_invitation_invalid` for an invitation
 * unknown, used, expired, or with another secret. Side effects: as receiveLinkHandshake.
 */
export const POST = defineRoute<LinkHandshake>({
  method: "POST",
  auth: "public",
  body: linkHandshakeSchema,
  handler: async ({ body }): Promise<LinkHandshakeAnswer> => receiveLinkHandshake(getDb(), body),
});
