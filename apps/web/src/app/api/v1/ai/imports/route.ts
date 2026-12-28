// route.ts: POST and GET /api/v1/ai/imports: an AI import of pasted text started, and the imports listed for review.

import { getDb, listAiImports, startAiImport } from "@app/core";
import {
  aiImportBodySchema,
  type AiImport,
  type AiImportBody,
  type AiImportsResponse,
} from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Starts an import of pasted text (201): queued for the worker, which reads it into proposals. Adults and admins
 * (403 otherwise); 409 `ai_off` while the provider is None. Side effects: as startAiImport.
 */
export const POST = defineRoute<AiImportBody>({
  method: "POST",
  plan: "ai",
  auth: "required",
  body: aiImportBodySchema,
  handler: async ({ principal, body }) => {
    const started: AiImport = await startAiImport(getDb(), principal, body.text);
    return json(started, 201);
  },
});

/** The newest 50 imports, newest first. Adults and admins (403 otherwise). */
export const GET = defineRoute({
  method: "GET",
  plan: "ai",
  auth: "required",
  handler: ({ principal }): Promise<AiImportsResponse> => listAiImports(getDb(), principal),
});
