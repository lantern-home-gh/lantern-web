// import-recipe-box.ts: copies one recipe box from Mealie or Tandoor into Lantern's, queued when an admin starts the
// import (startBoxImport).

import { IMPORT_RECIPE_BOX_QUEUE, getDb, runBoxImport, type ImportRecipeBoxJob } from "@app/core";
import type { JobDefinition } from "./job";

export const importRecipeBoxJob: JobDefinition<ImportRecipeBoxJob> = {
  queue: IMPORT_RECIPE_BOX_QUEUE,
  /**
   * Runs the import. The queue takes one job at a time, so imports run one after another; the service's failure is
   * recorded on the import, not thrown, so it isn't retried.
   *
   * Network calls and side effects: as {@link runBoxImport}.
   *
   * @param data - The import.
   * @param logger - The job's logger.
   */
  async run(data, logger) {
    const outcome = await runBoxImport(getDb(), data.importId);
    logger.info({ importId: data.importId, outcome }, "Recipe box import run");
  },
};
