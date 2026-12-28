// run-ai-import.ts: reads one AI import into proposals, queued when someone starts it (startAiImport or
// startFileImport), a PDF's text through pdf.js.

import { RUN_AI_IMPORT_QUEUE, getDb, runAiImport, type RunAiImportJob } from "@app/core";
import type { JobDefinition } from "./job";
import { readPdfText } from "./pdf-text";

export const runAiImportJob: JobDefinition<RunAiImportJob> = {
  queue: RUN_AI_IMPORT_QUEUE,
  /**
   * Runs the import. The queue takes one job at a time, so imports run one after another; a provider's failure is
   * recorded on the import, not thrown, so it isn't retried.
   *
   * Network calls and side effects: as {@link runAiImport}.
   *
   * @param data - The import.
   * @param logger - The job's logger.
   */
  async run(data, logger) {
    const outcome = await runAiImport(getDb(), data.importId, { readPdf: readPdfText });
    logger.info({ importId: data.importId, outcome }, "AI import run");
  },
};
