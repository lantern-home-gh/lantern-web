// sync-lists.ts: list sync: every minute, mirrors the lists whose syncs are due into their other services, in
// the household's words.

import { getDb, getHouseholdIntl, syncDueLists } from "@app/core";
import { workerTranslator } from "../messages";
import type { JobDefinition } from "./job";

export const syncListsJob: JobDefinition = {
  queue: "sync-lists",
  // Every minute, so a change in Lantern reaches the other service within one; a run with nothing due reads the syncs
  // and calls nothing.
  cron: "* * * * *",
  /**
   * Runs the list syncs that are due: changed since their last run, or on their 15-minute sweep or backoff.
   *
   * @param _data - Unused; the schedule sends nothing.
   * @param logger - The job's logger, for failed syncs.
   * Network calls and side effects: as {@link syncDueLists}.
   */
  async run(_data, logger) {
    const db = getDb();
    const { locale, timeFormat } = await getHouseholdIntl(db);
    // Each item's line as the list's text export words it, so it reads the same in the other service.
    const results = await syncDueLists(db, {
      words: { translate: workerTranslator(locale) },
      locale,
      timeFormat,
      logger,
    });
    for (const result of results) {
      if (result.added + result.updated + result.removed > 0) logger.info(result, "Synced a list");
    }
  },
};
