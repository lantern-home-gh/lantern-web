// route.ts: POST /api/v1/reports: a batch of usage and error reports from the app, a display, or the phone app, kept
// for the worker to send while the household sends reports.

import { getDb, keepClientReports } from "@app/core";
import { clientReportBatchSchema, type ClientReportBatch, type ReportsResponse } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Checks each report against TEL-2's schemas (400 for any that doesn't fit) and keeps the batch with the server's
 * context, or drops it while the household sends nothing, answering how many were kept. Any signed-in person or paired
 * display (401 otherwise); 422 `rate_limited` past 30 batches in 5 minutes. Side effects: outbox rows.
 */
export const POST = defineRoute<ClientReportBatch>({
  method: "POST",
  auth: "required",
  body: clientReportBatchSchema,
  handler: async ({ principal, body }): Promise<ReportsResponse> => ({
    kept: await keepClientReports(getDb(), principal, body.reports),
  }),
});
