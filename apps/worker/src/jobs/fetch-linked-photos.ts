// fetch-linked-photos.ts: linked households: every minute, fetches the photos of albums shared here that wait, from
// the households sharing them, and keeps each as this household's own.

import { fetchDueLinkedPhotos, getDb } from "@app/core";
import type { JobDefinition } from "./job";

export const fetchLinkedPhotosJob: JobDefinition = {
  queue: "fetch-linked-photos",
  plan: "photos",
  // Every minute, 20 photos at most a run, so a new album fills in within minutes and a run stays short.
  cron: "* * * * *",
  /**
   * Fetches the photos that are due.
   *
   * @param _data - Unused; the schedule sends nothing.
   * @param logger - The job's logger.
   * Network calls and side effects: as {@link fetchDueLinkedPhotos}.
   */
  async run(_data, logger) {
    const done = await fetchDueLinkedPhotos(getDb());
    if (done.fetched + done.failed > 0) logger.info(done, "Fetched linked households' photos");
  },
};
