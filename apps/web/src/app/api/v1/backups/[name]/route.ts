// route.ts: GET /api/v1/backups/:name: an admin downloads one of the database backups, to keep a copy or to move the
// household to an install of its own (docs/guide/restore.md).

import { backupDirectory, getDb, openBackup } from "@app/core";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Streams the backup as a download: never cached, never sniffed, and named as it's stored.
 *
 * @throws 403 for anyone but a signed-in admin, any display included, even with a PIN; 404 for a name that isn't a listed backup.
 * Side effects: writes `audit_log` (`backup.download`).
 */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  params: z.object({ name: z.string().min(1).max(200) }),
  handler: async ({ principal, params }): Promise<Response> => {
    const backup = await openBackup(getDb(), principal, backupDirectory(), params.name);
    return new Response(backup.stream, {
      headers: {
        "content-type": "application/octet-stream",
        "content-length": String(backup.bytes),
        "content-disposition": `attachment; filename="${backup.name}"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  },
});
