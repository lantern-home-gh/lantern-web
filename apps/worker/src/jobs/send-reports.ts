// send-reports.ts: sends the outbox's usage and error reports to Umami and GlitchTip every 5 minutes while the household
// sends reports (packages/core/src/reports/send.ts).

import { getDb, sendDueReports } from "@app/core";
import type { JobDefinition } from "./job";

export const sendReportsJob: JobDefinition = {
  queue: "send-reports",
  cron: "*/5 * * * *",
  /**
   * Sends what's waiting, unless a failure's backoff hasn't passed; empties the outbox while nothing is to be sent.
   *
   * @param _data - Unused; the schedule sends nothing.
   * @param logger - The job's logger, for failed sends.
   * Network calls and side effects: as {@link sendDueReports}.
   */
  async run(_data, logger) {
    await sendDueReports(getDb(), { logger });
  },
};
