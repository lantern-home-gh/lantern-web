// send-link-shares.ts: linked households: every minute, pushes the shared calendars and albums that changed, or whose
// sweep or backoff time has come, to the households they're shared with.

import { getDb, planAllows, sendDueAlbumShares, sendDueShares } from "@app/core";
import type { JobDefinition } from "./job";

/** Whether this process has said the link key can't be read, so it says it once rather than every minute. */
let unreadableWarned = false;

export const sendLinkSharesJob: JobDefinition = {
  queue: "send-link-shares",
  // Every minute, so a change reaches the other household within one; a run with nothing due reads the shares only.
  cron: "* * * * *",
  /**
   * Pushes the shares that are due.
   *
   * @param _data - Unused; the schedule sends nothing.
   * @param logger - The job's logger.
   * Network calls and side effects: as {@link sendDueShares} and {@link sendDueAlbumShares}.
   */
  async run(_data, logger) {
    const calendars = await sendDueShares(getDb());
    // Once per process: nothing goes to linked households until an admin puts the old APP_SECRET_KEY back or resets it.
    if (calendars.unreadable === true) {
      if (!unreadableWarned) {
        unreadableWarned = true;
        logger.warn(
          "Nothing is sent to linked households: their key can't be read with this APP_SECRET_KEY. Put the old one back, or reset it in the app.",
        );
      }
      return;
    }
    if (calendars.sent + calendars.failed > 0) logger.info(calendars, "Pushed shared calendars");
    // Albums are photos, which the free plan leaves out (HOST-1); calendars are shared on every plan.
    if (!planAllows("photos")) return;
    const albums = await sendDueAlbumShares(getDb());
    if (albums.sent + albums.failed > 0) logger.info(albums, "Pushed shared albums");
  },
};
