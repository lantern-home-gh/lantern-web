// heartbeat.ts: a job that only logs. It runs every five minutes, so the logs show that scheduling, the queue, and the
// worker all work end to end.

import type { JobDefinition } from "./job";

/** Logs "Heartbeat" every five minutes. */
export const heartbeat: JobDefinition = {
  queue: "heartbeat",
  cron: "*/5 * * * *",
  run(_data, logger) {
    logger.info("Heartbeat");
    return Promise.resolve();
  },
};
