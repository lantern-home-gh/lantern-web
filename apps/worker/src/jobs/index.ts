// index.ts: every job the worker runs. Add a job here to register its queue, schedule, and handler.

import { heartbeat } from "./heartbeat";
import { addBudgetRepeatsJob } from "./add-budget-repeats";
import { backupJob, backupNowJob } from "./backup";
import { checkUpdatesJob } from "./check-updates";
import { approveUploadJob } from "./approve-upload";
import { fetchLinkPreviewsJob } from "./fetch-link-previews";
import { checkNewProductsJob, findProductDuplicatesJob } from "./find-product-duplicates";
import type { JobDefinition } from "./job";
import { moveUploadsJob } from "./move-uploads";
import { purgeDeletedJob } from "./purge-deleted";
import { purgeIdempotencyKeysJob } from "./purge-idempotency-keys";
import { refreshWeatherJob } from "./refresh-weather";
import { importRecipeBoxJob } from "./import-recipe-box";
import { resetDemoJob } from "./reset-demo";
import { runAiImportJob } from "./run-ai-import";
import { sendImportReportJob } from "./send-import-report";
import { sendPushJob } from "./send-push";
import { sendReportsJob } from "./send-reports";
import { sendLinkSharesJob } from "./send-link-shares";
import { sendRemindersJob } from "./send-reminders";
import { sweepBucketJob } from "./sweep-bucket";
import { syncFeedsJob } from "./sync-feeds";
import { syncImmichJob } from "./sync-immich";
import { syncListsJob } from "./sync-lists";

/** The jobs the worker registers on start. */
export const jobs: readonly JobDefinition[] = [
  heartbeat,
  purgeIdempotencyKeysJob,
  purgeDeletedJob,
  resetDemoJob,
  syncFeedsJob,
  refreshWeatherJob,
  backupJob,
  backupNowJob,
  syncImmichJob,
  sendPushJob,
  sendImportReportJob,
  sendRemindersJob,
  runAiImportJob,
  checkUpdatesJob,
  syncListsJob,
  importRecipeBoxJob,
  sendLinkSharesJob,
  fetchLinkPreviewsJob,
  findProductDuplicatesJob,
  checkNewProductsJob,
  approveUploadJob,
  moveUploadsJob,
  sweepBucketJob,
  addBudgetRepeatsJob,
  sendReportsJob,
];

/**
 * Jobs an older version scheduled that this one doesn't have. pg-boss keeps a schedule until it's told otherwise, and
 * would go on queuing a job every minute that nobody takes.
 */
export const retiredQueues: readonly string[] = ["fetch-linked-photos"];
