// approve-upload.ts: carries out an adult's approval of a relative's upload, queued when they approve it, in the worker
// where a phone's HEIC can be decoded.

import { APPROVE_UPLOAD_QUEUE, getDb, runUploadApproval, type ApproveUploadJob } from "@app/core";
import { HEIC_THREAD } from "./heic";
import type { JobDefinition } from "./job";

export const approveUploadJob: JobDefinition<ApproveUploadJob> = {
  queue: APPROVE_UPLOAD_QUEUE,
  plan: "photos",
  /**
   * Carries out the approval; a failure to read the photo is recorded on the upload, not thrown, so it isn't retried.
   *
   * Side effects: as {@link runUploadApproval}.
   *
   * @param data - The upload.
   * @param logger - The job's logger.
   */
  async run(data, logger) {
    const outcome = await runUploadApproval(getDb(), data.uploadId, { heicThread: HEIC_THREAD });
    logger.info({ uploadId: data.uploadId, outcome }, "Upload approval run");
  },
};
