// outbox.ts: usage and error reports kept for the worker to send: a client's batch, a route's 500, and a job that
// failed for good, each with the server's context, only while the household sends reports, within the outbox's caps.

// TEL-3 (#1873, SPEC Section 6.21; docs/decisions/1873-reports-outbox.md). Every report is checked against TEL-2's
// schemas before it's kept, so the outbox never holds a field a schema refuses. A report that arrives while the
// household sends nothing (no address, an unanswered household, or off) is dropped, never kept for later. Keeping a
// report must never break what it reports on, so the server's own errors are recorded best effort.
import {
  type ClientReport,
  nowInstant,
  type ReportContext,
  type Report,
  reportSchema,
  scrubMessage,
  type ServerError,
  stackFrames,
  type Temporal,
} from "@app/shared";
import * as z from "zod";
import type { Db, Tx } from "../db";
import type { Prisma } from "../generated/prisma/client";
import { fromInstant } from "../db/dates";
import { ValidationFailedError } from "../errors";
import { getPlan } from "../plan";
import type { Principal } from "../principal";
import { AttemptLimiter } from "../devices/elevation";
import { reportPersonId } from "./report-ids";
import { reportsActive, reportsUrl } from "./state";

/** The oldest report the outbox keeps. */
export const OUTBOX_MAX_AGE_DAYS = 7;

/** The most reports the outbox keeps; past it the oldest go. */
export const OUTBOX_MAX_REPORTS = 10_000;

/** Batches one person or display may send: 30 in 5 minutes, ten times what a busy screen sends. */
export const reportsLimiter = new AttemptLimiter(30, 300);

/** The household's fields a report's context reads. */
const HOUSEHOLD_FIELDS = {
  locale: true,
  reportsOn: true,
  reportsAnsweredAt: true,
  reportId: true,
} as const;

/** The household as a report's context reads it. */
interface ReportsHousehold {
  readonly locale: string;
  readonly reportsOn: boolean;
  readonly reportsAnsweredAt: Date | null;
  readonly reportId: string;
}

/**
 * A report as a JSON column takes it: encoded by `reportSchema`'s codecs (instants as their ISO text), which checks
 * it whole again, so a row never holds what the outbox's schema would refuse.
 *
 * @param value - The report and its context.
 * @returns Plain JSON, as `reportSchema` reads it back.
 * @throws ZodError when the report doesn't fit the schema.
 */
function encodeReport(value: Report): Prisma.InputJsonValue {
  return z.encode(reportSchema, value);
}

/**
 * The household's language as a report carries it: the language and region only, such as `en-GB`, never a script or
 * extension that could narrow it further.
 *
 * @param locale - The household's locale.
 * @returns The language, `en` for a locale that doesn't read.
 */
export function reportLanguage(locale: string): string {
  try {
    const { language, region } = new Intl.Locale(locale);
    const code = /^[a-z]{2,3}$/u.test(language) ? language : "en";
    return region !== undefined && /^[A-Z]{2}$/u.test(region) ? `${code}-${region}` : code;
  } catch {
    return "en";
  }
}

/**
 * The version every report names: the build's `APP_VERSION`, baked into the web build and the worker's bundle.
 *
 * @returns The version, or `dev` for a build that names none.
 */
function reportVersion(): string {
  const version = process.env.APP_VERSION ?? "dev";
  return /^[0-9A-Za-z.+-]{1,60}$/u.test(version) ? version : "dev";
}

/**
 * The server's context for a report.
 *
 * @param household - The household.
 * @param person - The hashed person, or null.
 * @returns The context.
 */
function contextOf(household: ReportsHousehold, person: string | null): ReportContext {
  return {
    version: reportVersion(),
    plan: getPlan(),
    language: reportLanguage(household.locale),
    household: household.reportId,
    person,
  };
}

/**
 * The household, when it sends reports now; null otherwise, so nothing is kept.
 *
 * @param db - The database.
 * @returns The household, or null.
 */
async function sendingHousehold(db: Db): Promise<ReportsHousehold | null> {
  // Read nothing while there's nowhere to send, the default, so an install without reports pays no query.
  if (reportsUrl() === null) return null;
  const household = await db.household.findFirst({ select: HOUSEHOLD_FIELDS });
  return household !== null && reportsActive(household) ? household : null;
}

/**
 * Who a report is from, hashed: the login, or a display's device, never the member a PIN elevated.
 *
 * @param principal - Who sent it.
 * @returns The hashed id, or null for anyone else.
 */
function personOf(principal: Principal): string | null {
  switch (principal.kind) {
    case "user":
      return reportPersonId(principal.userId);
    case "device":
    case "device-elevated":
      return reportPersonId(principal.deviceId);
    default:
      return null;
  }
}

/**
 * Drops what's past the outbox's caps: anything older than 7 days, and all but the newest 10,000.
 *
 * @param db - The database, or a transaction.
 * @param now - The current instant.
 * Side effects: deletes outbox rows.
 */
export async function trimOutbox(db: Db | Tx, now = nowInstant()): Promise<void> {
  const oldest = fromInstant(now.subtract({ hours: OUTBOX_MAX_AGE_DAYS * 24 }));
  await db.reportOutbox.deleteMany({ where: { createdAt: { lt: oldest } } });
  await db.$executeRaw`DELETE FROM report_outbox WHERE id IN
    (SELECT id FROM report_outbox ORDER BY id DESC OFFSET ${OUTBOX_MAX_REPORTS})`;
}

/**
 * Keeps a client's batch for sending, with the server's context, while the household sends reports.
 *
 * @param db - The database.
 * @param principal - Who sent it: a signed-in person or a paired display.
 * @param reports - The batch, already checked against `clientReportBatchSchema`.
 * @param options - For tests: the limiter and the time.
 * @param options.limiter - The rate limit.
 * @param options.now - The current instant.
 * @returns How many were kept: all of them, or none while the household sends nothing.
 * @throws ValidationFailedError `rate_limited` past 30 batches in 5 minutes from one person or display.
 * Side effects: outbox rows, trimmed to the caps.
 */
export async function keepClientReports(
  db: Db,
  principal: Principal,
  reports: readonly ClientReport[],
  options: { readonly limiter?: AttemptLimiter; readonly now?: Temporal.Instant } = {},
): Promise<number> {
  const person = personOf(principal);
  if (person === null) return 0;
  const now = options.now ?? nowInstant();
  if (!(options.limiter ?? reportsLimiter).allow(person, now)) {
    throw new ValidationFailedError(
      "Too many reports; try again in a few minutes.",
      "rate_limited",
    );
  }
  const household = await sendingHousehold(db);
  if (household === null) return 0;
  const context = contextOf(household, person);
  const rows = reports.map((report) => ({
    kind: report.kind === "error" ? "error" : "usage",
    // Parsed whole again, so a row never holds what the outbox's own schema would refuse.
    body: encodeReport({ report, context }),
  }));
  await db.reportOutbox.createMany({ data: rows });
  await trimOutbox(db, now);
  return rows.length;
}

/**
 * Records one of the server's own errors (a route's 500, or a job that failed for good) while the household sends
 * reports: its name, its message scrubbed, and its frames, never its cause or anything it held.
 *
 * @param database - Gives the database, asked for only once there's somewhere to send, so a process without one (a
 *   unit test, the demo) never opens a connection here.
 * @param error - What was thrown.
 * @param where - The route's pattern (`serverRoutePattern`) or the job's name.
 * @returns Whether it was kept.
 * Side effects: an outbox row, trimmed to the caps. Never throws: a report that can't be kept is dropped.
 */
export async function recordServerError(
  database: () => Db,
  error: unknown,
  where: string,
): Promise<boolean> {
  try {
    if (reportsUrl() === null) return false;
    const db = database();
    const household = await sendingHousehold(db);
    if (household === null) return false;
    const thrown = error instanceof Error ? error : new Error(String(error));
    const report: ServerError = {
      kind: "error",
      at: nowInstant(),
      surface: "server",
      name: /^[A-Za-z][A-Za-z0-9_.]{0,59}$/u.test(thrown.name) ? thrown.name : "Error",
      message: scrubMessage(thrown.message),
      frames: stackFrames(thrown.stack),
      where,
    };
    // Anything the schema refuses (a `where` that isn't a pattern) throws here and is dropped below.
    await db.reportOutbox.create({
      data: { kind: "error", body: encodeReport({ report, context: contextOf(household, null) }) },
    });
    await trimOutbox(db);
    return true;
  } catch {
    return false;
  }
}

/**
 * Empties the outbox: the setting turned off, or nowhere left to send.
 *
 * @param db - The database, or a transaction.
 * Side effects: deletes every outbox row.
 */
export async function emptyOutbox(db: Db | Tx): Promise<void> {
  await db.reportOutbox.deleteMany({});
}
