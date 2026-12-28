// fetch-link-previews.ts: fetches the pages list comments link to, for their previews: as a comment with links is
// saved, and every minute for those still due.

import { LINK_PREVIEWS_QUEUE, fetchDueLinkPreviews, getDb } from "@app/core";
import type { JobDefinition } from "./job";

export const fetchLinkPreviewsJob: JobDefinition = {
  queue: LINK_PREVIEWS_QUEUE,
  // Every minute, 20 pages at most a run; a run with nothing due is two small queries.
  cron: "* * * * *",
  /**
   * Fetches the previews that are due; none while link previews are off.
   *
   * @param _data - Unused; both the schedule and a comment send nothing.
   * @param logger - The job's logger.
   * Network calls and side effects: as {@link fetchDueLinkPreviews}.
   */
  async run(_data, logger) {
    const done = await fetchDueLinkPreviews(getDb(), {
      version: process.env.APP_VERSION ?? "dev",
    });
    if (done.ready + done.failed > 0) logger.info(done, "Fetched link previews");
  },
};
