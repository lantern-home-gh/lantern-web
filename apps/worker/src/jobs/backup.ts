// backup.ts: database backups. `backup` checks every 15 minutes whether tonight's 03:00 (household time) backup is due;
// `backup-now` runs one when an admin asks. Both prune what is past retention afterwards (packages/core/src/backups/).

import { backupAndPrune, getDb, nightlyBackupDue, type Logger } from "@app/core";
import type { JobDefinition } from "./job";

/** The queue an admin's "Back up now" goes to. */
export const BACKUP_NOW_QUEUE = "backup-now";

/**
 * Backs up, prunes, and logs the outcome.
 *
 * @param logger - The job's logger.
 * @returns Resolves when done.
 * @throws Error when pg_dump fails, so pg-boss retries the job.
 */
async function backUp(logger: Logger): Promise<void> {
  const { file, pruned } = await backupAndPrune();
  logger.info({ file: file.name, bytes: file.bytes, pruned }, "Backed up the database");
}

export const backupJob: JobDefinition = {
  queue: "backup",
  cron: "*/15 * * * *",
  /**
   * Backs up when tonight's backup is due in the household's zone.
   *
   * @param _data - Unused.
   * @param logger - The job's logger.
   */
  async run(_data, logger) {
    if (await nightlyBackupDue(getDb())) await backUp(logger);
  },
};

export const backupNowJob: JobDefinition = {
  queue: BACKUP_NOW_QUEUE,
  /**
   * Backs up at once.
   *
   * @param _data - Who asked; unused.
   * @param logger - The job's logger.
   */
  async run(_data, logger) {
    await backUp(logger);
  },
};
