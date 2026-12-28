// route.ts: POST /api/v1/ai/imports/:id/apply: the proposals the reviewer chose, as edited, written to the household.

import { applyAiImport, getDb } from "@app/core";
import {
  aiApplyBodySchema,
  aiImportParamsSchema,
  type AiApplyBody,
  type AiApplyResponse,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Applies the chosen proposals, repeatably until it succeeds: a retry writes only what's missing. Adults and admins,
 * who must be allowed each kind they apply (403 otherwise, before anything is written); 404 for an unknown import; 409
 * `not_ready` or `already_applied`; 422 for a proposal a writer refuses. Side effects: as applyAiImport.
 */
export const POST = defineRoute<AiApplyBody, undefined, { id: string }>({
  method: "POST",
  plan: "ai",
  auth: "required",
  body: aiApplyBodySchema,
  params: aiImportParamsSchema,
  handler: ({ principal, body, params }): Promise<AiApplyResponse> =>
    applyAiImport(getDb(), principal, params.id, body),
});
