// route.ts: GET /api/v1/export: an admin downloads everything the household has as one zip, data.json and photos/,
// without passwords, PINs, tokens, or link secrets. A data export, not a backup (that is the pg_dump).

import { exportEverything, getDb } from "@app/core";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Streams the zip as an attachment.
 *
 * @throws 403 for anyone but a signed-in admin, any display included, even with a PIN.
 * Side effects: audited as `household.export`.
 */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: async ({ principal }): Promise<Response> => {
    const { stream, fileName } = await exportEverything(getDb(), principal);
    return new Response(stream, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    });
  },
});
