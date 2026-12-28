// add-budget-repeats.ts: a daily job that adds each monthly repeat's copy once its day comes (packages/core/src/budget/).

import { addDueRepeats, getDb } from "@app/core";
import type { JobDefinition } from "./job";

/**
 * Runs once a day (UTC). A copy lands on the run after its day starts on the household's clock, so at most a day
 * late; the repeat's next month only moves on with each copy, so a missed run adds the copies on the next.
 */
export const addBudgetRepeatsJob: JobDefinition = {
  queue: "add-budget-repeats",
  plan: "budget",
  cron: "20 4 * * *",
  /**
   * Adds the due copies and logs how many.
   *
   * @param _data - Unused.
   * @param logger - The job's logger.
   */
  async run(_data, logger) {
    const added = await addDueRepeats(getDb());
    if (added > 0) logger.info({ added }, "Added repeating transactions");
  },
};
