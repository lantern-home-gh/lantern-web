// route.ts: PATCH and DELETE /api/v1/calendar-feeds/:id: one feed's name, members, and contents, and revoking it.

import { getDb, revokeOutboundFeed, updateOutboundFeed } from "@app/core";
import {
  outboundFeedParamsSchema,
  outboundFeedUpdateSchema,
  type OutboundFeedUpdate,
} from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Changes a feed; its link stays. Admins and adults; 404 for an unknown or revoked feed. */
export const PATCH = defineRoute<OutboundFeedUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: outboundFeedParamsSchema,
  body: outboundFeedUpdateSchema,
  handler: ({ principal, params, body }) => updateOutboundFeed(getDb(), principal, params.id, body),
});

/** Revokes a feed and answers 204: its link answers 404 from now on. Admins and adults. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: outboundFeedParamsSchema,
  handler: async ({ principal, params }) => {
    await revokeOutboundFeed(getDb(), principal, params.id);
    return noContent();
  },
});
