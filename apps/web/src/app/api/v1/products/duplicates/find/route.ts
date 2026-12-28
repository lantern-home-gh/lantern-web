// route.ts: POST /api/v1/products/duplicates/find: Find duplicates, a check over every product, which the
// worker runs.

import { requestDuplicateCheck } from "@app/core";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Queues a check over every product and answers 202; pairs it finds close reach the Products page through `product`
 * notices. Works with or without AI (LST-11). For adults and admins, or a display with an adult's PIN (403); 409
 * `too_many_checks` past five an hour. Side effects: as requestDuplicateCheck.
 */
export const POST = defineRoute({
  method: "POST",
  auth: "required",
  handler: async ({ principal }) => {
    await requestDuplicateCheck(principal);
    return json({ queued: true }, 202);
  },
});
