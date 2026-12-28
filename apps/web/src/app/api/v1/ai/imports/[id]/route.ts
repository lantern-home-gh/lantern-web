// route.ts: GET /api/v1/ai/imports/:id: one AI import and its proposals, for its review.

import { getAiImport, getDb } from "@app/core";
import { aiImportParamsSchema, type AiImport } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The import. Adults and admins (403 otherwise); 404 for an unknown or purged one. */
export const GET = defineRoute<undefined, undefined, { id: string }>({
  method: "GET",
  plan: "ai",
  auth: "required",
  params: aiImportParamsSchema,
  handler: ({ principal, params }): Promise<AiImport> => getAiImport(getDb(), principal, params.id),
});
