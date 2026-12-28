// send-import-report.ts: sends the household's report of a correction someone made to a recipe import, queued once the
// save commits while Help improve recipe import is on.

import {
  SEND_IMPORT_REPORT_QUEUE,
  getDb,
  sendHouseholdReport,
  type SendImportReportJob,
} from "@app/core";
import type { JobDefinition } from "./job";

export const sendImportReportJob: JobDefinition<SendImportReportJob> = {
  queue: SEND_IMPORT_REPORT_QUEUE,
  /**
   * Sends the report. An intake that can't take it just now throws, and pg-boss retries by the job's own policy
   * (`queueHouseholdReport`); one that refuses it is logged and dropped, and nothing goes once an admin has turned the
   * setting off.
   *
   * @param data - What the import read.
   * @param logger - The job's logger.
   * Network calls and side effects: as {@link sendHouseholdReport}.
   */
  async run(data, logger) {
    const outcome = await sendHouseholdReport(getDb(), data.readId, {
      version: process.env.APP_VERSION ?? "dev",
    });
    if (outcome === "refused") {
      logger.warn({ readId: data.readId }, "Lantern Home's intake refused an import correction");
    }
  },
};
