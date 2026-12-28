// purge-idempotency-keys.ts: a daily job that forgets idempotency keys older than the 7-day window (SPEC Section
// 7), so the table holds a week of outcomes and no more.

import { getDb, purgeIdempotencyKeys } from "@app/core";
import type { JobDefinition } from "./job";

/** Deletes expired keys once a day, in the quiet hours (UTC). */
export const purgeIdempotencyKeysJob: JobDefinition = {
  queue: "purge-idempotency-keys",
  cron: "20 3 * * *",
  async run(_data, logger) {
    const removed = await purgeIdempotencyKeys(getDb());
    logger.info({ removed }, "Purged expired idempotency keys");
  },
};
