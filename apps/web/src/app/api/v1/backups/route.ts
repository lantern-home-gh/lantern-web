// route.ts: GET and POST /api/v1/backups: admins list the database backups in the data directory, and ask the worker
// for one now (it has pg_dump; the web process doesn't run it).

import { authorize, backupDirectory, listBackups } from "@app/core";
import type { Backup } from "@app/shared";
import { enqueue } from "@/server/jobs";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The worker queue "Back up now" goes to (apps/worker/src/jobs/backup.ts). */
const BACKUP_NOW_QUEUE = "backup-now";

/**
 * Lists the backups, newest first.
 *
 * @throws 403 for anyone but a signed-in admin, any display included, even with a PIN.
 */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: async ({ principal }): Promise<Backup[]> => {
    authorize(principal, "household.export");
    return listBackups(backupDirectory());
  },
});

/**
 * Queues a backup now and answers 202; the list shows it once the worker has written it.
 *
 * @throws 403 for anyone but a signed-in admin, any display included, even with a PIN.
 * Side effects: queues a `backup-now` job.
 */
export const POST = defineRoute({
  method: "POST",
  auth: "required",
  handler: async ({ principal }): Promise<Response> => {
    authorize(principal, "household.export");
    await enqueue(BACKUP_NOW_QUEUE, {});
    return Response.json({ queued: true }, { status: 202 });
  },
});
