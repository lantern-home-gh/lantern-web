// route.ts: POST /api/v1/budget/entries/:id/receipt/read: the AI's read of a receipt for a transaction already there,
// the file as the body, so the transaction's editor can offer what the receipt says.

import { getDb, startReceiptRead } from "@app/core";
import type { AiImport } from "@app/shared";
import * as z from "zod";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Starts a read of the file sent as the request's body (201), whatever its Content-Type says: Lantern goes by its first
 * bytes (BUD-8, #2039). The transaction's payer only: 403 for children, the contributor, displays, and `payer_only` for
 * an adult with a share who didn't pay; 404 for a transaction unknown, deleted, or not in the caller's budget; 409
 * `budget_off`, `ai_off` with the provider at None, or `images_unsupported` for a photo the model can't read; 422
 * `file_too_large` past 10 MB or `unsupported_file`. The import is followed through `GET /ai/imports/:id`. Side
 * effects: as startReceiptRead.
 */
export const POST = defineRoute<undefined, undefined, { id: string }>({
  method: "POST",
  plan: "budget",
  auth: "required",
  params: z.object({ id: z.uuid() }),
  handler: async ({ principal, params, request }) => {
    const started: AiImport = await startReceiptRead(getDb(), principal, params.id, request.body);
    return json(started, 201);
  },
});
