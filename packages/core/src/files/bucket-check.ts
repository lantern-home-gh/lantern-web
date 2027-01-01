// bucket-check.ts: what the web server and the worker each look at once as they start: that the storage bucket can be
// listed and has the photos moved before, or that none are in a bucket that isn't set any more.

import type { Db } from "../db";
import type { Logger } from "../logger";
import { recordServerError } from "../reports/outbox";
import { assertHolds, movedFiles } from "./bucket-marker";
import { getBucket } from "./bucket-store";
import type { StoredName } from "./store";

/**
 * Checks the storage bucket once. It may only be down for now, and everything but its photos works without it, so a
 * failure never stops Lantern.
 *
 * Only a listing shows an APP_S3_ENDPOINT with the bucket's name in front: the service then looks for every photo one
 * folder too deep and says it's missing, where it says a listing can't be done (docs/integrations/s3.md, "Errors").
 *
 * @param database - Gives the database client.
 * @param where - Which process, for the report, named as a job is.
 * @param logger - The process's logger.
 * @param env - The environment, for APP_S3_*. The caller has read the settings already, so they're whole.
 * @returns Resolves once it's checked; never rejects.
 *
 * Network calls: one listing of the bucket, and a look for a photo moved before. Side effects: an error in the log and a
 * server error report when it can't be listed, or when photos are in a bucket and it's another one or none is set.
 */
export async function checkBucket(
  database: () => Db,
  where: "start-web" | "start-worker",
  logger: Logger,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  try {
    const bucket = getBucket(env);
    const moved = await movedBefore(database);
    if (bucket !== null) {
      await bucket.client.list(bucket.prefix);
      await assertHolds(bucket, moved);
    } else if (moved.length > 0) {
      throw new Error(
        "Photos are in a storage bucket, and APP_S3_* isn't set, so they can't show.",
      );
    }
  } catch (error) {
    logger.error(
      { err: error },
      "The storage bucket failed its check, so uploaded photos may not show (docs/integrations/s3.md)",
    );
    await recordServerError(database, error, where);
  }
}

/**
 * Some of the files that are only in the bucket.
 *
 * @param database - Gives the database client.
 * @returns Their names; none when the database can't be read, which others say as Lantern starts.
 */
async function movedBefore(database: () => Db): Promise<StoredName[]> {
  try {
    return await movedFiles(database());
  } catch {
    return [];
  }
}
