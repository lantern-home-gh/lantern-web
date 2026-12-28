// purge-deleted.ts: a daily job that forgets rows deleted over 30 days ago and photo files no row names, and ends recipe
// box imports a run left unfinished, in the quiet hours (packages/core/src/purge/).

import { failStaleBoxImports, getDb, purgeDeleted } from "@app/core";
import type { JobDefinition } from "./job";

/** Purges once a day (UTC), after the idempotency keys. */
export const purgeDeletedJob: JobDefinition = {
  queue: "purge-deleted",
  cron: "40 3 * * *",
  /**
   * Purges, ends recipe box imports left running or queued (`failStaleBoxImports`, which clears their tokens), and
   * logs what went.
   *
   * @param _data - Unused.
   * @param logger - The job's logger.
   */
  async run(_data, logger) {
    const counts = await purgeDeleted(getDb());
    const interruptedImports = await failStaleBoxImports(getDb());
    logger.info({ ...counts, interruptedImports }, "Purged deleted rows and stray photo files");
  },
};
