// main.ts: entry point of the worker process.

// Loads the demo household into an empty non-production database, gives a household from before products its products
// once, records the sizes of photos stored without one, makes the key pair for notifications, checks the storage bucket,
// starts the job runner and the inbox watcher, and stops them cleanly on SIGTERM or SIGINT, even when the signal arrives
// while still starting.

import {
  backfillPhotoSizes,
  backfillProducts,
  checkBucket,
  repairStrayCups,
  createLogger,
  ensurePushKeys,
  getDb,
  getS3Settings,
  seedDemoIfEmpty,
} from "@app/core";
import { startInboxWatcher, type RunningInboxWatcher } from "./inbox-watcher";
import { startWorker, type Worker } from "./worker";

const logger = createLogger("worker");
const connectionString = process.env.DATABASE_URL;

/**
 * Stops the worker and the inbox watcher and logs how it went; a stop that fails sets a non-zero exit code.
 *
 * @param worker - The running worker.
 * @param watcher - The inbox watcher, once started.
 * @returns Resolves once pg-boss, the watcher, and the shared database client have closed their connections (or failed
 * to).
 */
async function stop(worker: Worker, watcher?: RunningInboxWatcher): Promise<void> {
  try {
    await Promise.all([worker.stop(), watcher?.stop()]);
    // NOTE: the shared client's pool goes last, once no job can query. Left open, its idle connections would keep the
    // process alive until node-postgres's 10-second idle timeout, which outlasts Docker's stop timeout (#1085).
    await getDb().$disconnect();
    logger.info("Worker stopped");
  } catch (error) {
    logger.error({ err: error }, "Worker didn't stop cleanly");
    process.exitCode = 1;
  }
}

/**
 * What's wrong with the storage bucket's settings. Moving or removing photos by half of them could only go wrong.
 *
 * @returns It in the settings' own words, or null when they're whole or none is set.
 */
function bucketProblem(): string | null {
  try {
    getS3Settings();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const problem = bucketProblem();
if (connectionString === undefined || connectionString === "") {
  logger.fatal("DATABASE_URL is not set; see .env.example.");
  process.exitCode = 1;
} else if (problem !== null) {
  logger.fatal(problem);
  process.exitCode = 1;
} else {
  // Docker sends SIGTERM to stop a container; SIGINT is Ctrl+C. The handlers go in before the worker starts: a signal
  // that arrived while pg-boss was still starting would otherwise reach Node's default handler and kill the process
  // mid-start, with no clean stop (issue #96). A signal during start is remembered, and the worker stops as soon as it
  // is up. The process then exits on its own once pg-boss and the database client have closed their connections, so a
  // handle left open shows up as a stop that hangs (the integration test checks it doesn't).
  // An object, not two `let`s: the handlers change it, which TypeScript's narrowing can't see across the await.
  const state: {
    worker: Worker | undefined;
    watcher: RunningInboxWatcher | undefined;
    signalled: boolean;
  } = {
    worker: undefined,
    watcher: undefined,
    signalled: false,
  };
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      if (state.signalled) return;
      state.signalled = true;
      logger.info({ signal }, "Stopping");
      if (state.worker !== undefined) void stop(state.worker, state.watcher);
    });
  }
  logger.info("Starting");
  // PHO-2: not waited for, since a silent bucket takes seconds to give up on, and jobs run without it.
  void checkBucket(getDb, "start-worker", logger);
  // OPS-6: outside production, an empty database gets the demo household (SET-3), and this log gets its admin's
  // password once. A seed that fails leaves the database as it was (one transaction) and must not keep jobs from
  // running, so it is logged and the worker starts anyway.
  try {
    await seedDemoIfEmpty(getDb(), { env: process.env, logger });
  } catch (error) {
    logger.error({ err: error }, "Couldn't load the demo household");
  }
  // LST-10: a household from before products gets them once (#419). A run that fails is logged, keeps what it did,
  // and is finished by the next start; it must not keep jobs from running either.
  try {
    const counts = await backfillProducts(getDb());
    if (counts !== null) {
      logger.info(counts, "Gave older grocery items, recipes, and keywords products");
    }
  } catch (error) {
    logger.error({ err: error }, "Couldn't give older grocery items and recipes their products");
  }
  // LST-10: products and recipe lines the parser named with a stray "c." before it read it as a cup (#1330); like the
  // backfill, a failed run is logged and finished by the next start.
  try {
    const repaired = await repairStrayCups(getDb());
    if (repaired.merged + repaired.renamed + repaired.recipes > 0) {
      logger.info(repaired, 'Repaired products and recipes named with a stray "c."');
    }
  } catch (error) {
    logger.error({ err: error }, 'Couldn\'t repair products named with a stray "c."');
  }
  // PHO-6: photos stored before sizes were recorded (#605) get theirs from their files, for storage usage; like the
  // products, a failed run is logged and finished by the next start.
  try {
    const sized = await backfillPhotoSizes(getDb());
    if (sized > 0) logger.info({ sized }, "Recorded the sizes of older photos");
  } catch (error) {
    logger.error({ err: error }, "Couldn't record the sizes of older photos");
  }
  // APP-4: the household's VAPID key pair is made on first start, before any browser can subscribe; a failure (no
  // APP_SECRET_KEY) is logged, and the first subscription tries again.
  try {
    if (await ensurePushKeys(getDb())) {
      logger.info("Made the household's key pair for notifications");
    }
  } catch (error) {
    logger.error({ err: error }, "Couldn't make the household's key pair for notifications");
  }
  try {
    const worker = await startWorker({ connectionString, logger });
    state.worker = worker;
    // EML-1: the inbox watcher holds a connection open rather than running as a job, so it starts beside the runner.
    if (!state.signalled) state.watcher = startInboxWatcher(connectionString, logger);
    if (state.signalled) await stop(worker, state.watcher);
  } catch (error) {
    logger.fatal({ err: error }, "Worker failed to start");
    process.exitCode = 1;
    // As in stop(): so the process exits now, for Docker to restart it, not once the pool's connections idle out.
    await getDb().$disconnect();
  }
}
