// route.ts: POST /api/v1/me/media-ticket: a ticket the mobile app puts in its media addresses, since its images can't
// send the app token.

import { createMediaTicket, getDb } from "@app/core";
import type { MediaTicket } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Answers with a ticket for media, good for 24 hours. 401 without credentials or for a revoked app; 403
 * `app_token_required` for a request without an app token, such as a browser's.
 */
export const POST = defineRoute({
  method: "POST",
  auth: "required",
  secretResponse: true,
  handler: async ({ request }): Promise<MediaTicket> => createMediaTicket(getDb(), request.headers),
});
