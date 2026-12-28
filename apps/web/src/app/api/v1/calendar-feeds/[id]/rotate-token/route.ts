// route.ts: POST /api/v1/calendar-feeds/:id/rotate-token: a new link for a feed; the old one stops working.

import { getDb, rotateOutboundFeedToken } from "@app/core";
import { outboundFeedParamsSchema, type OutboundFeedWithLink } from "@app/shared";
import { publicBaseUrl } from "@/server/base-url";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Answers with the feed and its new link, shown only now. Admins and adults; 404 for an unknown or revoked feed. */
export const POST = defineRoute<undefined, undefined, Params>({
  method: "POST",
  auth: "required",
  secretResponse: true,
  params: outboundFeedParamsSchema,
  handler: ({ principal, params, request }): Promise<OutboundFeedWithLink> =>
    rotateOutboundFeedToken(getDb(), principal, params.id, publicBaseUrl(request)),
});
