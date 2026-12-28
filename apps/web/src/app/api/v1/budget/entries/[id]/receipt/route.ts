// route.ts: /api/v1/budget/entries/:id/receipt: a transaction's receipt, read by whoever reads the transaction (GET),
// and uploaded or replaced by its payer (PUT).

import { attachReceipt, getDb, openReceipt } from "@app/core";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The receipt's bytes (200), never cached and never in the photo library (BUD-8). Adults and admins who read the
 * transaction: 403 for children, the contributor, and displays; 409 `budget_off`; 404 for a transaction without a
 * receipt, deleted, or that the caller can't read.
 */
export const GET = defineRoute<undefined, undefined, { id: string }>({
  method: "GET",
  plan: "budget",
  auth: "required",
  params: z.object({ id: z.uuid() }),
  handler: async ({ principal, params }) => {
    const { bytes, mimeType } = await openReceipt(getDb(), principal, params.id);
    return new Response(new Uint8Array(bytes), {
      headers: {
        // SECURITY: the type is the one the import's bytes were judged to be; nosniff and a sandbox keep a crafted
        // file inert, and private, uncached answers keep a receipt's card digits and address off shared caches.
        "Content-Type": mimeType,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, no-store",
      },
    });
  },
});

/**
 * Keeps the file sent as the request's body as the transaction's receipt, replacing any it had (204), whatever its
 * Content-Type says: Lantern goes by its first bytes (BUD-8, #2038). The payer only: 403 for children, the
 * contributor, displays, and `payer_only` for an adult with a share who didn't pay; 409 `budget_off`; 404 for a
 * transaction unknown, deleted, or not in the caller's budget; 422 `file_too_large` past 10 MB or `unsupported_file`.
 * Side effects: as attachReceipt.
 */
export const PUT = defineRoute<undefined, undefined, { id: string }>({
  method: "PUT",
  plan: "budget",
  auth: "required",
  params: z.object({ id: z.uuid() }),
  handler: async ({ principal, params, request }) => {
    await attachReceipt(getDb(), principal, params.id, request.body);
    return new Response(null, { status: 204 });
  },
});
