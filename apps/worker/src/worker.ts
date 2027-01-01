// worker.ts: the job runner: connects pg-boss to the database, registers every job's queue, schedule, and handler, and
// stops cleanly.

import { getDb, getDbPoolSize, planAllows, recordServerError, type Logger } from "@app/core";
import { PgBoss } from "pg-boss";
import { jobs as allJobs, retiredQueues } from "./jobs";
import type { JobDefinition } from "./jobs/job";

/** A running worker. */
export interface Worker {
  /**
   * Stops taking jobs and waits for running ones to finish, for at most {@link STOP_TIMEOUT_MS}. Jobs still running
   * then are failed, and pg-boss retries them later. Closes the database connections.
   */
  stop(): Promise<void>;
}

/**
 * How long {@link Worker.stop} lets running jobs finish. Kept under Docker's default 10-second stop timeout, after
 * which Docker kills the process and jobs are left active until pg-boss expires them.
 */
export const STOP_TIMEOUT_MS = 8_000;

/**
 * Starts the worker: installs or upgrades pg-boss's tables in its own `pgboss` schema, creates each job's queue and
 * schedule, drops the schedules of jobs Lantern no longer has, and starts polling for jobs.
 *
 * Side effects: database writes (pg-boss's schema, queues, and schedules); holds a connection pool until stopped;
 * logs each job that throws, at error level, before pg-boss retries it, and keeps one that failed for good as an error
 * report while the household sends them.
 *
 * @param options - What the worker connects to and logs to.
 * @param options.connectionString - The database URL.
 * @param options.logger - Receives the worker's logs; each job gets a child logger with its queue and ID.
 * @param options.jobs - The jobs to register; defaults to every job in src/jobs/index.ts.
 * @returns The running worker.
 * @throws Error if `APP_DB_POOL_SIZE` isn't a positive whole number, the database can't be reached, or pg-boss can't
 * install its schema.
 */
export async function startWorker(options: {
  connectionString: string;
  logger: Logger;
  jobs?: readonly JobDefinition[];
}): Promise<Worker> {
  const { logger, jobs = allJobs } = options;
  const boss = new PgBoss({
    connectionString: options.connectionString,
    schema: "pgboss",
    application_name: "worker",
    // pg-boss's own default is 10 connections; APP_DB_POOL_SIZE keeps a hosted household's worker small on a shared
    // server (docs/decisions/1715-db-pool-size.md).
    max: getDbPoolSize(),
  });
  // pg-boss reports errors from its background loops (polling, maintenance) here instead of throwing; without a
  // listener, Node would treat the "error" event as an uncaught exception and exit.
  boss.on("error", (error) => {
    logger.error({ err: error }, "Job queue error");
  });
  await boss.start();

  try {
    for (const job of jobs) {
      // Creating a queue that already exists does nothing, so every start can declare all of them.
      await boss.createQueue(job.queue);
      // With each job's retries, so a failure on its last try can be told from one pg-boss will retry.
      await boss.work<object, unknown, { includeMetadata: true }>(
        job.queue,
        { includeMetadata: true },
        async (batch) => {
          for (const { id, data, retryCount, retryLimit } of batch) {
            const jobLogger = logger.child({ queue: job.queue, jobId: id });
            // Left out by the plan (HOST-1): done without running, so neither a schedule nor a queued one does anything.
            if (job.plan !== undefined && !planAllows(job.plan)) continue;
            try {
              await job.run(data, jobLogger);
            } catch (error) {
              // pg-boss keeps the error in the job's row and retries by the queue's policy, but logs nothing, so a job
              // that kept failing (sharp missing in the local stack, #651) was silent here.
              jobLogger.error({ err: error }, "Job failed");
              // Failed for good: kept as an error report while the household sends them (TEL-3). Never throws.
              if (retryCount >= retryLimit) await recordServerError(getDb, error, job.queue);
              throw error;
            }
          }
        },
      );
      if (job.cron !== undefined) {
        await boss.schedule(job.queue, job.cron);
      }
    }
    for (const queue of retiredQueues) await boss.unschedule(queue);
  } catch (error) {
    // Close the pool, or its open connections would keep the failed process from exiting.
    await boss.stop({ graceful: false });
    throw error;
  }

  logger.info({ queues: jobs.map((job) => job.queue) }, "Worker started");
  return {
    stop: () => boss.stop({ graceful: true, timeout: STOP_TIMEOUT_MS }),
  };
}
