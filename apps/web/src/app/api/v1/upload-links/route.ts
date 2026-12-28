// route.ts: GET and POST /api/v1/upload-links: the private links relatives without a login upload photos through,
// for adults and admins.

import { createUploadLink, getDb, listUploadLinks } from "@app/core";
import { createUploadLinkRequestSchema, type CreateUploadLinkRequest } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** The live links, newest first, each with its uploads waiting. Adults and admins (403 otherwise). */
export const GET = defineRoute({
  method: "GET",
  plan: "photos",
  auth: "required",
  handler: async ({ principal }) => json(await listUploadLinks(getDb(), principal)),
});

/**
 * Makes a link (201) and answers it with its token, shown this once. Adults and admins (403 otherwise); 400 for a bad
 * body. Side effects: as createUploadLink.
 */
export const POST = defineRoute<CreateUploadLinkRequest>({
  method: "POST",
  plan: "photos",
  auth: "required",
  secretResponse: true,
  body: createUploadLinkRequestSchema,
  handler: async ({ principal, body }) =>
    json(await createUploadLink(getDb(), principal, body), 201),
});
