// check-updates.ts: the opt-in update check: reads the release the image's channel offers while APP_UPDATE_CHECK_URL
// is set, twice a day while it succeeds (packages/core/src/updates/updates.ts).

import { checkDueUpdate, getDb } from "@app/core";
import type { JobDefinition } from "./job";

export const checkUpdatesJob: JobDefinition = {
  queue: "check-updates",
  // Every quarter hour, so a worker restarted with the address set shows its first answer soon; a run with nothing due
  // reads one row and sends nothing.
  cron: "*/15 * * * *",
  /**
   * Reads the release the image's channel offers if a check is due: the latest, or on `next` the newest, betas too.
   *
   * @param _data - Unused; the schedule sends nothing.
   * @param logger - The job's logger, for failed checks.
   * Network calls: `APP_UPDATE_CHECK_URL`, or the releases list beside it, when due. Side effects: as
   *   {@link checkDueUpdate}.
   */
  async run(_data, logger) {
    const outcome = await checkDueUpdate(getDb(), { logger });
    if (outcome === "checked") logger.info("Checked for a newer release");
  },
};
