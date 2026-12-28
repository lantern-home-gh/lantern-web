// route.ts: POST /api/v1/recipes/import-reports: a person's report of how they corrected a recipe import from a link,
// sent to Lantern Home's intake.

// FB-5; docs/decisions/2025-import-corrections.md.

import { getDb, sendImportReport } from "@app/core";
import { importReportRequestSchema, type ImportReportRequest } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Sends the report of the recipe's import (what it read beside the recipe as saved, its caption, the counts, and the
 * person's note), and answers 204 once the intake has it.
 *
 * Errors: 401 without credentials; 403 for a child, the contributor, or a display without an adult's PIN; 400 for a body
 * out of shape; 409 `import_reports_off` while `APP_IMPORT_REPORTS_URL` is empty, `nothing_to_report` for a recipe
 * with no correction kept from the last 30 days, `already_reported` the second time; 422 `too_many_reports` past 10 an
 * hour, or when the intake says so; 502 `report_not_sent` when the intake can't be reached or refuses it.
 *
 * Network calls: one POST to the intake. Side effects: marks the import reported.
 */
export const POST = defineRoute<ImportReportRequest>({
  method: "POST",
  auth: "required",
  body: importReportRequestSchema,
  handler: async ({ principal, body }) => {
    await sendImportReport(getDb(), principal, body, {
      version: process.env.APP_VERSION ?? "dev",
    });
    return noContent();
  },
});
