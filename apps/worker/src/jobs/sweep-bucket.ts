// sweep-bucket.ts: clears photo files nobody has any more out of the storage bucket, where one is set.

import { getDb, sweepBucket } from "@app/core";
import type { JobDefinition } from "./job";

export const sweepBucketJob: JobDefinition = {
  queue: "sweep-bucket",
  // Once a day, half an hour after the purge, which drops the rows and removes their files itself where it can. On every
  // plan, as the move there is.
  cron: "10 4 * * *",
  /**
   * Moves the strays to the bucket's `deleted/` folder. What stops it fails the job, which is how it's reported.
   *
   * @param _data - Unused; the schedule sends nothing.
   * @param logger - The job's logger.
   * Network calls and side effects: as {@link sweepBucket}.
   */
  async run(_data, logger) {
    const moved = await sweepBucket(getDb());
    if (moved > 0) logger.info({ moved }, "Cleared stray photo files out of the storage bucket");
  },
};
