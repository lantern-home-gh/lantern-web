// route.ts: GET and POST /api/v1/calendar-feeds: the household's outbound feeds, and making one.

import { createOutboundFeed, getDb, listOutboundFeeds } from "@app/core";
import { newOutboundFeedSchema, type NewOutboundFeed, type OutboundFeed } from "@app/shared";
import { publicBaseUrl } from "@/server/base-url";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** The feeds that still work, without their links. Admins and adults (403 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<OutboundFeed[]> => listOutboundFeeds(getDb(), principal),
});

/**
 * Makes a feed and answers 201 with its link, the only time the link is shown. Admins and adults; 422
 * `unknown_member`. Side effects: as createOutboundFeed.
 */
export const POST = defineRoute<NewOutboundFeed>({
  method: "POST",
  auth: "required",
  secretResponse: true,
  body: newOutboundFeedSchema,
  handler: async ({ principal, body, request }) =>
    json(await createOutboundFeed(getDb(), principal, body, publicBaseUrl(request)), 201),
});
