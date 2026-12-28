// route.ts: POST /api/v1/ai/imports/file: an AI import of a PDF or a photo of a paper schedule, the file as the body.

import { getDb, startFileImport } from "@app/core";
import type { AiImport } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Starts an import of the file sent as the request's body (201), whatever its Content-Type says: Lantern goes by its
 * first bytes. Adults and admins (403 otherwise); 409 `ai_off` with the provider at None, or `images_unsupported` for a
 * photo the model can't read; 422 `file_too_large` past 10 MB or `unsupported_file`. Side effects: as startFileImport.
 */
export const POST = defineRoute({
  method: "POST",
  plan: "ai",
  auth: "required",
  handler: async ({ principal, request }) => {
    const started: AiImport = await startFileImport(getDb(), principal, request.body);
    return json(started, 201);
  },
});
