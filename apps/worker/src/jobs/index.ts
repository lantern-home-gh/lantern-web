// index.ts: every job the worker runs. Add a job here to register its queue, schedule, and handler.

import { heartbeat } from "./heartbeat";
import { addBudgetRepeatsJob } from "./add-budget-repeats";
import { backupJob, backupNowJob } from "./backup";
import { checkUpdatesJob } from "./check-updates";
import { approveUploadJob } from "./approve-upload";
import { fetchLinkPreviewsJob } from "./fetch-link-previews";
import { fetchLinkedPhotosJob } from "./fetch-linked-photos";
import { checkNewProductsJob, findProductDuplicatesJob } from "./find-product-duplicates";
import type { JobDefinition } from "./job";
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
  fetchLinkedPhotosJob,
  fetchLinkPreviewsJob,
  findProductDuplicatesJob,
  checkNewProductsJob,
  approveUploadJob,
  addBudgetRepeatsJob,
  sendReportsJob,
];
