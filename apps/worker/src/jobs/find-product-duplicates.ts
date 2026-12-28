// find-product-duplicates.ts: the duplicate products check: every night over every product, and from Find
// duplicates; and every 15 minutes over the products made since it last finished.

import {
  DUPLICATES_QUEUE,
  NEW_PRODUCTS_QUEUE,
  UnavailableError,
  checkForDuplicates,
  getDb,
  type Logger,
} from "@app/core";
import type { JobDefinition } from "./job";

/**
 * Runs a check and logs what it did. A provider that fails is logged, not thrown: the check's state keeps its code
 * for Integrations, and a retry would only ask the failing provider again.
 *
 * @param full - Every product, or only the new ones.
 * @param logger - The job's logger.
 */
async function check(full: boolean, logger: Logger): Promise<void> {
  try {
    const run = await checkForDuplicates(getDb(), { full });
    if (run.judged > 0 || run.split > 0) logger.info(run, "Checked products for duplicates");
  } catch (error) {
    if (!(error instanceof UnavailableError)) throw error;
    logger.warn({ code: error.code }, "The AI provider couldn't check products for duplicates");
  }
}

/** Every product, in the quiet hours (UTC) after the purge, and whenever Find duplicates queues it. */
export const findProductDuplicatesJob: JobDefinition = {
  queue: DUPLICATES_QUEUE,
  cron: "50 3 * * *",
  /**
   * Checks every product.
   *
   * @param _data - Unused.
   * @param logger - The job's logger.
   */
  async run(_data, logger) {
    await check(true, logger);
  },
};

/** The products made since the last check, every 15 minutes; nothing is sent when there are none. */
export const checkNewProductsJob: JobDefinition = {
  queue: NEW_PRODUCTS_QUEUE,
  cron: "*/15 * * * *",
  /**
   * Checks the new products.
   *
   * @param _data - Unused.
   * @param logger - The job's logger.
   */
  async run(_data, logger) {
    await check(false, logger);
  },
};
