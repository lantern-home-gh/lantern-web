// route.ts: POST /api/v1/budget/shares/:id/send-back: the adult a share counts for gives it back to the payer.

import { getDb, sendBackShare } from "@app/core";
import * as z from "zod";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** Path parameters: the share. */
const paramsSchema = z.object({ id: z.uuid() });

/**
 * Sends one's share back, its amount going onto the payer's own share, and answers 204 (BUD-4). The share's own adult
 * only: 404 for anyone else and a share already sent back; 409 `budget_off`; 422 `own_share` for the payer's own.
 */
export const POST = defineRoute<undefined, undefined, Params>({
  method: "POST",
  plan: "budget",
  auth: "required",
  params: paramsSchema,
  handler: async ({ principal, params }) => {
    await sendBackShare(getDb(), principal, params.id);
    return noContent();
  },
});
