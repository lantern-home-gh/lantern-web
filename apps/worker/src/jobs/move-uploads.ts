// move-uploads.ts: moves the photos people upload from this server's disk into the storage bucket, where one is set.

import { getDb, moveUploads } from "@app/core";
import type { JobDefinition } from "./job";

export const moveUploadsJob: JobDefinition = {
  queue: "move-uploads",
  // Every minute, so a new photo is on the disk for only a few. On every plan, since Free has avatars and recipe photos.
  cron: "* * * * *",
  /**
   * Moves what's waiting, for a few minutes at most.
   *
   * @param _data - Unused; the schedule sends nothing.
   * @param logger - The job's logger, for a move that fails.
   * Network calls and side effects: as {@link moveUploads}.
   */
  async run(_data, logger) {
    await moveUploads(getDb(), { logger });
  },
};
