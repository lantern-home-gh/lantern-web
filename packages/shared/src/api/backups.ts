// backups.ts: database backups on the wire: GET /api/v1/backups lists them, POST /api/v1/backups queues one.

import * as z from "zod";
import { instantSchema } from "../temporal";

export const backupSchema = z.object({
  name: z.string(),
  bytes: z.int().min(0),
  createdAt: instantSchema,
  /** `backup`: nightly or on request. `pre-migrate`: taken before an update applied migrations. */
  kind: z.enum(["backup", "pre-migrate"]),
});

export const backupsResponseSchema = z.array(backupSchema);

/** The answer to "Back up now": queued for the worker, which has pg_dump. */
export const backupQueuedSchema = z.object({ queued: z.literal(true) });

export type Backup = z.infer<typeof backupSchema>;
