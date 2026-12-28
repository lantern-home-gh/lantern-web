// reset-demo.ts: the "reset to demo" job: empties the database and loads the demo household again, here in the worker
// so the new admin password is printed to this log, as on the first seed.

import { RESET_DEMO_QUEUE, getDb, resetToDemo, type ResetRequester } from "@app/core";
import type { JobDefinition } from "./job";

/** What the web process sends: who asked. */
export interface ResetDemoData {
  readonly requestedBy?: ResetRequester;
}

export const resetDemoJob: JobDefinition<ResetDemoData> = {
  queue: RESET_DEMO_QUEUE,
  /**
   * Resets, refusing in production (the route already does; this is the second lock).
   *
   * @param data - Who asked.
   * @param logger - The job's logger, which gets the new credentials.
   * Side effects: everything {@link resetToDemo} does.
   */
  async run(data, logger) {
    await resetToDemo(getDb(), {
      env: process.env,
      logger,
      requestedBy: data.requestedBy ?? { userId: null, memberId: null },
    });
  },
};
