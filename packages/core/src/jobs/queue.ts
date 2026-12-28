// queue.ts: sending background jobs from the web process to the worker through pg-boss, for the few actions that must
// run in the worker (reset to demo, whose new password belongs in the worker log, and pushes).

// The worker owns the queues' handlers and schedules; this side only sends.

import { PgBoss, type SendOptions } from "pg-boss";
import { getDbPoolSize } from "../env";
import { createLogger } from "../logger";

let sender: Promise<PgBoss> | undefined;

/**
 * Sends one job to a queue, starting a sending-only pg-boss on first use (no supervision or scheduling, which the
 * worker does).
 *
 * @param queue - The queue; created if the worker hasn't started yet, so the job waits for it.
 * @param data - The job's data, stored as JSON.
 * @param options - This job's own retry policy and expiry, where the queue's defaults don't suit it.
 * @returns The job's id, or `null` when pg-boss declined it.
 * @throws Error when the database can't be reached; the next call tries to connect again.
 * Side effects: writes the job into the `pgboss` schema.
 */
export async function sendJob(
  queue: string,
  data: object,
  options?: SendOptions,
): Promise<string | null> {
  sender ??= startSender().catch((error: unknown) => {
    sender = undefined;
    throw error;
  });
  const boss = await sender;
  await boss.createQueue(queue);
  return options === undefined ? boss.send(queue, data) : boss.send(queue, data, options);
}

/**
 * Starts the sending-only pg-boss.
 *
 * @returns It, started.
 * @throws Error if `APP_DB_POOL_SIZE` isn't a positive whole number, or the database can't be reached.
 */
async function startSender(): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString: process.env.DATABASE_URL,
    schema: "pgboss",
    // Sized by APP_DB_POOL_SIZE like the Prisma pool, since this one opens in both roles: the web's writes and the
    // worker's pushes send through it (docs/decisions/1715-db-pool-size.md).
    max: getDbPoolSize(),
    supervise: false,
    schedule: false,
  });
  // As in the worker: pg-boss reports background errors as events, and an unhandled one would crash the process.
  const logger = createLogger("jobs");
  boss.on("error", (error) => {
    logger.error({ err: error }, "Job queue error");
  });
  await boss.start();
  return boss;
}
