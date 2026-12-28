// import-reports.ts: a report of how someone corrected a recipe import from a link, built from what the import read and
// the recipe as saved, and sent to Lantern Home's intake at APP_IMPORT_REPORTS_URL by a person or by the household.

// FB-5 (docs/decisions/2025-import-corrections.md). A person's report goes when they press Send. A household's goes for
// every correction while an admin has turned Help improve recipe import on, queued once the save commits and sent by
// the worker, retrying while the intake can't be reached. Either carries only the report's fields: no household names,
// no contact, nothing else from the recipe. The intake is Lantern Home's own fixed address, set by whoever runs the
// server, so it goes through a plain fetch with no redirects, as usage reports do, rather than the SSRF guard meant
// for links people paste.

import {
  importCountsSchema,
  importReadSchema,
  importReportSite,
  isCorrection,
  nowInstant,
  reportText,
  type ImportReport,
  type ImportReportErrorCode,
  type ImportReportRequest,
  type Temporal,
} from "@app/shared";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { AttemptLimiter } from "../devices/elevation";
import { ConflictError, UnavailableError, ValidationFailedError } from "../errors";
import { importReportsUrl } from "../feedback";
import { getHouseholdSettings } from "../household/household";
import { sendJob } from "../jobs/queue";
import { createLogger } from "../logger";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { KEEP_IMPORT_READS, savedText, type CheckedImport } from "./import-reads";
import { importLimitKey } from "./limit-key";

const logger = createLogger("import-reports");

/** The worker's queue for a household's reports. */
export const SEND_IMPORT_REPORT_QUEUE = "send-import-report";

/** A household's report waiting to be sent: what the import read. */
export interface SendImportReportJob {
  readonly readId: string;
}

/** Reports a person (or an elevated display) may send an hour: more than a household needs, and a cap on the intake. */
export const reportLimiter = new AttemptLimiter(10, 3600);

/** How long the intake has to answer. */
const TIMEOUT_MS = 10_000;

/** A household's report is tried six times, from 30 seconds doubling to 10 minutes, as a push is. */
const RETRIES = { retryLimit: 5, retryDelay: 30, retryBackoff: true, retryDelayMax: 600 } as const;

/** Each refusal's words, for the person; the editor words them itself from the code. */
const MESSAGES: Readonly<Record<ImportReportErrorCode, string>> = {
  import_reports_off: "This Lantern doesn't send import reports.",
  too_many_reports: "That's a lot of reports for one hour. Try again later.",
  report_not_sent: "The report couldn't be sent. Try again later.",
  nothing_to_report: "There's no change to this recipe's import to report.",
  already_reported: "This import was reported already.",
};

/** What the intake said of a report. */
type Delivery = "sent" | "limited" | "refused" | "unreachable";

/**
 * Posts a report to the intake.
 *
 * @param url - The intake.
 * @param report - The report.
 * @param fetcher - The fetch to use.
 * @returns `sent` for a 2xx, `limited` for a 429, `unreachable` for a 5xx or no answer at all, which may be sent again
 *   later, and `refused` for any other answer, which the same report would get again.
 *
 * Network calls: one POST, no redirects followed, within 10 seconds.
 */
async function deliver(
  url: string,
  report: ImportReport,
  fetcher: typeof fetch,
): Promise<Delivery> {
  let response: Response;
  try {
    response = await fetcher(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": `Lantern/${report.version} (self-hosted family hub; import report)`,
      },
      body: JSON.stringify(report),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return "unreachable";
  }
  // Read and dropped: the intake's answer says nothing Lantern keeps.
  await response.arrayBuffer().catch(() => undefined);
  if (response.ok) return "sent";
  if (response.status === 429) return "limited";
  return response.status >= 500 ? "unreachable" : "refused";
}

/**
 * A report from what an import read and its recipe as saved now.
 *
 * @param db - The database client.
 * @param readId - What the import read.
 * @param sent - Who sends it, the version, and a person's note.
 * @param sent.sentBy - A person, or the household's setting.
 * @param sent.version - Lantern's version.
 * @param sent.note - A person's note.
 * @returns The report, or null when there's nothing to report: no such row, compared, kept and a correction, or its
 *   recipe gone.
 */
async function buildReport(
  db: Db,
  readId: string,
  sent: {
    readonly sentBy: ImportReport["sentBy"];
    readonly version: string;
    readonly note?: string;
  },
): Promise<{ readonly report: ImportReport; readonly reported: boolean } | null> {
  const row = await db.recipeImportRead.findUnique({ where: { id: readId } });
  if (row?.recipeId == null) return null;
  const read = importReadSchema.safeParse(row.read);
  const counts = importCountsSchema.safeParse(row.counts);
  if (!read.success || !counts.success || !isCorrection(counts.data)) return null;
  const recipe = await db.recipe.findUnique({ where: { id: row.recipeId } });
  if (recipe?.deletedAt !== null) return null;
  const { servings, photo, ...readText } = read.data;
  const report: ImportReport = {
    version: sent.version,
    link: row.link,
    site: importReportSite(row.link),
    outcome: row.outcome === "no_recipe" ? "no_recipe" : "imported",
    sentBy: sent.sentBy,
    caption: row.caption,
    read: { ...reportText(readText), servings, photo },
    saved: reportText(savedText(recipe)),
    counts: counts.data,
    ...(sent.note === undefined || sent.note === "" ? {} : { note: sent.note }),
  };
  return { report, reported: row.reportedAt !== null };
}

/**
 * Marks a report sent, so none goes twice.
 *
 * @param db - The database client.
 * @param readId - What the import read.
 * @param now - Now.
 *
 * Side effects: sets `recipe_import_read.reported_at`.
 */
async function markReported(db: Db, readId: string, now: Temporal.Instant): Promise<void> {
  await db.recipeImportRead.update({
    where: { id: readId },
    data: { reportedAt: fromInstant(now) },
  });
}

export interface ImportReportOptions {
  /** Lantern's version, sent with the report and in the user agent. */
  readonly version: string;
  /** For tests: the intake's address; `importReportsUrl()` by default. */
  readonly url?: string | null;
  /** For tests: the fetch; the global one by default. */
  readonly fetch?: typeof fetch;
  /** For tests: the limiter; the process's own by default. */
  readonly limiter?: AttemptLimiter;
  /** The current instant; tests inject one. */
  readonly now?: Temporal.Instant;
}

/**
 * Sends a person's report of how they corrected a recipe's import: its newest import from the last 30 days, compared
 * with its first save.
 *
 * @param db - The database client.
 * @param principal - Someone who may add recipes (`activities.write`), as importing needs.
 * @param request - The recipe and the person's note.
 * @param options - Lantern's version, and, for tests, the address, fetch, limiter, and time.
 * @returns The report as sent.
 * @throws ForbiddenError first; ConflictError `import_reports_off` while `APP_IMPORT_REPORTS_URL` is empty,
 *   `nothing_to_report` for a recipe with no correction kept, and `already_reported`; ValidationFailedError
 *   `too_many_reports` past 10 an hour, or when the intake answers 429; UnavailableError `report_not_sent` when the
 *   intake can't be reached in 10 seconds, redirects, or refuses it.
 *
 * Network calls: one POST to the intake. Side effects: marks the import reported.
 */
export async function sendImportReport(
  db: Db,
  principal: Principal,
  request: ImportReportRequest,
  options: ImportReportOptions,
): Promise<ImportReport> {
  authorize(principal, "activities.write");
  const url = options.url === undefined ? importReportsUrl() : options.url;
  if (url === null) throw new ConflictError(MESSAGES.import_reports_off, "import_reports_off");
  const now = options.now ?? nowInstant();
  const row = await db.recipeImportRead.findFirst({
    where: {
      recipeId: request.recipeId,
      createdAt: { gte: fromInstant(now.subtract(KEEP_IMPORT_READS)) },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  const built =
    row === null
      ? null
      : await buildReport(db, row.id, {
          sentBy: "person",
          version: options.version,
          ...(request.note === undefined ? {} : { note: request.note }),
        });
  if (built === null || row === null) {
    throw new ConflictError(MESSAGES.nothing_to_report, "nothing_to_report");
  }
  if (built.reported) throw new ConflictError(MESSAGES.already_reported, "already_reported");
  const limiter = options.limiter ?? reportLimiter;
  if (!limiter.allow(importLimitKey(principal), now)) {
    throw new ValidationFailedError(MESSAGES.too_many_reports, "too_many_reports");
  }
  const delivery = await deliver(url, built.report, options.fetch ?? fetch);
  if (delivery === "limited") {
    throw new ValidationFailedError(MESSAGES.too_many_reports, "too_many_reports");
  }
  if (delivery !== "sent") throw new UnavailableError(MESSAGES.report_not_sent, "report_not_sent");
  await markReported(db, row.id, now);
  return built.report;
}

/**
 * After a save has been compared and committed: queues the household's report of a correction while Help improve
 * recipe import is on and the install sends reports. Never fails the save it follows.
 *
 * @param db - The database client.
 * @param checked - What the save's comparison found, or null for none.
 *
 * Side effects: sends a `send-import-report` job; logs one that can't be queued.
 */
export async function queueHouseholdReport(db: Db, checked: CheckedImport | null): Promise<void> {
  if (checked === null || !isCorrection(checked.counts) || importReportsUrl() === null) return;
  try {
    if (!(await getHouseholdSettings(db)).importCorrections) return;
    await sendJob(
      SEND_IMPORT_REPORT_QUEUE,
      { readId: checked.id } satisfies SendImportReportJob,
      RETRIES,
    );
  } catch (error) {
    logger.warn({ err: error, readId: checked.id }, "An import correction couldn't be queued");
  }
}

/**
 * Sends the household's report of a correction, as the worker's job: only while Help improve recipe import is still on
 * and the install sends reports, once.
 *
 * @param db - The database client.
 * @param readId - What the import read.
 * @param options - Lantern's version, and, for tests, the address, fetch, and time.
 * @returns `sent`; `skipped` when the setting is off, the install sends nothing, there's nothing to report, or it was
 *   reported; or `refused` when the intake refused it, which isn't tried again.
 * @throws UnavailableError `report_not_sent` while the intake can't be reached or asks to wait (429), so the job is
 *   tried again later.
 *
 * Network calls: one POST to the intake. Side effects: marks the import reported once it's sent or refused.
 */
export async function sendHouseholdReport(
  db: Db,
  readId: string,
  options: Omit<ImportReportOptions, "limiter">,
): Promise<"sent" | "skipped" | "refused"> {
  const url = options.url === undefined ? importReportsUrl() : options.url;
  if (url === null || !(await getHouseholdSettings(db)).importCorrections) return "skipped";
  const built = await buildReport(db, readId, { sentBy: "household", version: options.version });
  if (built === null || built.reported) return "skipped";
  const delivery = await deliver(url, built.report, options.fetch ?? fetch);
  if (delivery === "limited" || delivery === "unreachable") {
    throw new UnavailableError(MESSAGES.report_not_sent, "report_not_sent");
  }
  // A refusal is as final as a delivery: the same report would be refused again.
  await markReported(db, readId, options.now ?? nowInstant());
  return delivery;
}
