// sync-immich.ts: keeps the linked Immich albums in step: every minute, syncs when the sync is due, every 15 minutes
// while it succeeds, at once after connecting or linking an album, and later while it fails.

import { getDb, syncDueImmich } from "@app/core";
import { HEIC_THREAD } from "./heic";
import type { JobDefinition } from "./job";

export const syncImmichJob: JobDefinition = {
  queue: "sync-immich",
  plan: "photos",
  // Every minute, so a newly linked album's photos start arriving within a minute; a run with nothing due reads one
  // row and calls nothing.
  cron: "* * * * *",
  /**
   * Syncs Immich if its sync is due.
   *
   * @param _data - Unused; the schedule sends nothing.
   * @param logger - The job's logger, for failed syncs.
   * Network calls and side effects: as {@link syncDueImmich}.
   */
  async run(_data, logger) {
    const result = await syncDueImmich(getDb(), { heicThread: HEIC_THREAD, logger });
    if (result !== null && (result.added > 0 || result.left > 0 || result.enlarged > 0)) {
      logger.info(result, "Synced Immich");
    }
  },
};
