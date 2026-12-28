// sync-feeds.ts: keeps subscribed calendars in step: every minute, syncs the feeds whose next sync is due. A feed that
// is healthy comes round every 15 minutes; a failing one backs off (packages/core/src/feeds/sync.ts).

import { getDb, syncDueFeeds } from "@app/core";
import type { JobDefinition } from "./job";

export const syncFeedsJob: JobDefinition = {
  queue: "sync-feeds",
  cron: "* * * * *",
  /**
   * Syncs the due feeds.
   *
   * @param _data - Unused; the schedule sends nothing.
   * @param logger - The job's logger, for failed syncs.
   * Network calls: each due feed's link. Side effects: as {@link syncDueFeeds}.
   */
  async run(_data, logger) {
    const synced = await syncDueFeeds(getDb(), { logger });
    if (synced > 0) logger.info({ synced }, "Synced calendar feeds");
  },
};
