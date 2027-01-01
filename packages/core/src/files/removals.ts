// removals.ts: removing files whose rows have already let them go, where a failure must neither undo what was done nor
// stop what comes after.

import type { Db } from "../db";
import { createLogger } from "../logger";
import { recordServerError } from "../reports/outbox";

const logger = createLogger("files");

/**
 * Removes files after the change that let them go has committed. Files can't roll back, so they go last, and the change
 * stands whatever happens here: a person who hid a photo mustn't be told it failed. Each removal is tried, and a file
 * left behind only takes space.
 *
 * @param db - The database client.
 * @param where - The route's pattern or the job's name, for the report.
 * @param removals - One call for each photo or file.
 * @returns How many failed.
 *
 * Side effects: deletes the files. When some can't be, one line in the log and one server error report, both with the
 * first failure.
 */
export async function removeAfterCommit(
  db: Db,
  where: string,
  removals: Iterable<() => Promise<void>>,
): Promise<number> {
  const errors: unknown[] = [];
  for (const removal of removals) {
    try {
      await removal();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) {
    logger.error({ err: errors[0], failed: errors.length, where }, "Couldn't remove photo files");
    await recordServerError(() => db, errors[0], where);
  }
  return errors.length;
}
