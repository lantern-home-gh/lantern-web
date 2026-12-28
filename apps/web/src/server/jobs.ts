// jobs.ts: the job sender the routes use, a module of its own so integration tests can replace it and assert what
// was queued without a pg-boss instance.

import { sendJob } from "@app/core";

/**
 * Queues a job for the worker.
 *
 * @param queue - The queue.
 * @param data - The job's data.
 * @param options - The job's own retry policy, where the queue's defaults don't suit it.
 * @returns The job's id, or `null` when pg-boss declined it.
 * Side effects: writes the job into the `pgboss` schema.
 */
export function enqueue(
  queue: string,
  data: object,
  options?: Parameters<typeof sendJob>[2],
): Promise<string | null> {
  return sendJob(queue, data, options);
}
