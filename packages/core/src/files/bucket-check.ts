// bucket-check.ts: what the web server and the worker each look at once as they start: that the storage bucket can be
// listed, or that no photo is waiting for a bucket that isn't set any more.

import type { Db } from "../db";
import type { Logger } from "../logger";
import { recordServerError } from "../reports/outbox";
import { getBucket } from "./bucket-store";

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
 * Network calls: one listing of the bucket. Side effects: an error in the log and a server error report when it can't be
 * listed, or when photos are in a bucket and none is set.
 */
export async function checkBucket(
  database: () => Db,
  where: "start-web" | "start-worker",
  logger: Logger,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  try {
    const bucket = getBucket(env);
    if (bucket !== null) await bucket.client.list(bucket.prefix);
    else if (await holdsPhotos(database)) {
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
 * Whether any row says its file is in a bucket.
 *
 * @param database - Gives the database client.
 * @returns True when one does; false when the database can't be read, which others say as Lantern starts.
 */
async function holdsPhotos(database: () => Db): Promise<boolean> {
  try {
    const db = database();
    const photo = await db.photo.findFirst({ where: { storage: "bucket", hidden: false } });
    const waiting = { storage: "bucket", status: "waiting" } as const;
    return photo !== null || (await db.photoUpload.findFirst({ where: waiting })) !== null;
  } catch {
    return false;
  }
}
