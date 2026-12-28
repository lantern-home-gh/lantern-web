// job.ts: what every background job declares, so the worker can register it in one place (src/jobs/index.ts).

import type { Logger, PlanFeature } from "@app/core";

/**
 * A kind of background job: its pg-boss queue, an optional schedule, and the function that does the work.
 *
 * @template Data - The job's payload, as sent to the queue.
 */
export interface JobDefinition<Data extends object = object> {
  /** pg-boss queue name. Changing it orphans jobs already queued under the old name. */
  readonly queue: string;
  /** Cron expression (UTC) for jobs pg-boss creates on a schedule; omit for jobs only sent on demand. */
  readonly cron?: string;
  /**
   * The feature of the household's plan the job belongs to (HOST-1): on the free plan, which leaves it out, the worker
   * completes each of its jobs without running it, so nothing it would fetch or add happens.
   */
  readonly plan?: PlanFeature;
  /**
   * Does the work for one job. Throwing fails the job, and pg-boss retries it according to the queue's policy.
   *
   * @param data - The payload sent with the job.
   * @param logger - A logger bound to this job.
   */
  run(data: Data, logger: Logger): Promise<void>;
}
