// route.ts: GET /api/v1/uploads: the photos relatives sent through upload links, waiting for an adult.

import { getDb, listUploads } from "@app/core";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** The uploads waiting, the newest first, each with its link's name. Adults and admins (403 otherwise). */
export const GET = defineRoute({
  method: "GET",
  plan: "photos",
  auth: "required",
  handler: async ({ principal }) => json(await listUploads(getDb(), principal)),
});
