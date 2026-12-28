// send.ts: the worker's sending of the outbox: usage to Umami's batch endpoint, errors to GlitchTip as Sentry
// envelopes, oldest first, backing off from 5 minutes to 6 hours while either fails.

// TEL-3 (#1873, SPEC Section 6.21; docs/decisions/1873-reports-outbox.md). The mapping is the one lantern-cloud's
// dashboards read: a screen is a pageview (the surface as the hostname, the route pattern as the URL), an event is a
// named event with its fields as event data, the person is the distinct id cut to Umami's 50 characters, and one
// identify per person per request carries the household's report id, the version, the plan, and the language as
// session data. The User-Agent is built from the browser and system families alone. Errors go one envelope each, with
// no Sentry library and no user IP. The addresses are the operator's (environment variables), not a user's, so they
// go through a plain fetch: no redirects, a timeout, and no SSRF guard, which would refuse an Umami on the LAN.
import { randomUUID } from "node:crypto";
import { nowInstant, type Report, reportSchema, Temporal } from "@app/shared";
import type { Db } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import type { Logger } from "../logger";
import { emptyOutbox, trimOutbox } from "./outbox";
import { reportsActive, reportsUrl } from "./state";

/** The most reports one run reads; the rest wait for the next. */
const RUN_LIMIT = 1_000;

/** The most usage reports one Umami request carries. */
const UMAMI_CHUNK = 100;

/** How long one request may take. */
const REQUEST_TIMEOUT_MS = 15_000;

/** The first wait after a failure, and the longest. */
const BACKOFF_FIRST_MINUTES = 5;
const BACKOFF_MAX_MINUTES = 360;

/** What a run did. */
export type SendOutcome = "off" | "waiting" | "empty" | "sent" | "failed";

/** A JSON object, as Umami and GlitchTip take one. */
type JsonObject = Record<string, unknown>;

/** A request that failed, with the code the sender's state keeps. */
class SendFailure extends Error {
  /**
   * A failure.
   *
   * @param code - `umami_<status>`, `glitchtip_<status>`, or `unreachable`.
   */
  constructor(readonly code: string) {
    super(code);
  }
}

/** The system part of the User-Agent, by family: a common device's, with nothing of the person's own. */
const UA_SYSTEMS: Record<string, string> = {
  ios: "iPhone; CPU iPhone OS 18_0 like Mac OS X",
  android: "Linux; Android 14; K",
  macos: "Macintosh; Intel Mac OS X 10_15_7",
  windows: "Windows NT 10.0; Win64; x64",
  linux: "X11; Linux x86_64",
  chromeos: "X11; CrOS x86_64 14541.0.0",
  other: "X11; Linux x86_64",
};

/**
 * A User-Agent made from a browser's and a system's families alone, so Umami counts them and nothing else, and
 * never takes it for a bot.
 *
 * @param browser - The browser's family.
 * @param os - The system's family.
 * @returns The User-Agent.
 */
export function userAgentFor(browser: string, os: string): string {
  const system = UA_SYSTEMS[os] ?? "X11; Linux x86_64";
  const mobile = os === "ios" || os === "android" ? " Mobile" : "";
  const chrome = `AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0${mobile} Safari/537.36`;
  switch (browser) {
    case "safari":
      return `Mozilla/5.0 (${system}) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0${mobile} Safari/605.1.15`;
    case "firefox":
      return `Mozilla/5.0 (${system}; rv:132.0) Gecko/20100101 Firefox/132.0`;
    case "edge":
      return `Mozilla/5.0 (${system}) ${chrome} Edg/130.0.0.0`;
    case "samsung":
      return `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0${mobile} Safari/537.36`;
    default:
      return `Mozilla/5.0 (${system}) ${chrome}`;
  }
}

/** A client's usage report: a screen or an event. */
type UsageReport = Report & {
  readonly report: Extract<Report["report"], { kind: "screen" | "event" }>;
};

/**
 * Umami's items for some usage reports from one browser and system: an identify per person before their first
 * report, then a pageview per screen and a named event per event.
 *
 * @param reports - The reports, oldest first.
 * @param website - `APP_TELEMETRY_SITE`.
 * @returns The batch's items.
 */
export function umamiItems(reports: readonly UsageReport[], website: string): JsonObject[] {
  const items: JsonObject[] = [];
  const identified = new Set<string>();
  for (const { report, context } of reports) {
    // Umami keeps the first 50 characters of a distinct id; cut here, so what it keeps is what was sent.
    const id = context.person?.slice(0, 50);
    const base = {
      website,
      hostname: report.surface,
      language: context.language,
      timestamp: Math.floor(report.at.epochMilliseconds / 1000),
      ...(id === undefined ? {} : { id }),
    };
    if (id !== undefined && !identified.has(id)) {
      identified.add(id);
      items.push({
        type: "identify",
        payload: {
          ...base,
          data: {
            household: context.household,
            version: context.version,
            plan: context.plan,
            language: context.language,
          },
        },
      });
    }
    items.push(
      report.kind === "screen"
        ? { type: "event", payload: { ...base, url: report.route } }
        : {
            type: "event",
            payload: {
              ...base,
              url: report.route ?? "/",
              name: report.event.name,
              data: report.event.fields,
            },
          },
    );
  }
  return items;
}

/** Where GlitchTip takes envelopes, and the key that goes with them, from a Sentry DSN. */
export interface GlitchtipTarget {
  readonly url: string;
  readonly key: string;
}

/**
 * Reads a Sentry DSN (`https://<key>@<host>[/<path>]/<project>`) into its envelope endpoint and key.
 *
 * @param dsn - `APP_TELEMETRY_DSN`.
 * @returns The target, or null for a DSN that's empty or doesn't read.
 */
export function glitchtipTarget(dsn: string | undefined): GlitchtipTarget | null {
  if (dsn === undefined || dsn.trim() === "") return null;
  try {
    const url = new URL(dsn);
    const segments = url.pathname.split("/").filter((segment) => segment !== "");
    const project = segments.pop();
    if (url.username === "" || project === undefined || !/^\d+$/u.test(project)) return null;
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const prefix = segments.length === 0 ? "" : `/${segments.join("/")}`;
    return { url: `${url.origin}${prefix}/api/${project}/envelope/`, key: url.username };
  } catch {
    return null;
  }
}

/** An error report: a client's or the server's own. */
type ErrorReport = Report & { readonly report: Extract<Report["report"], { kind: "error" }> };

/**
 * A Sentry event for an error report: its name, message, and frames (outermost first, as Sentry lists them), the
 * release, and tags for the surface, plan, language, household, and families; the person only as the hashed id, and
 * no IP address.
 *
 * @param entry - The report.
 * @returns The event.
 */
export function sentryEvent(entry: ErrorReport): JsonObject {
  const { report, context } = entry;
  const client = report.surface !== "server";
  return {
    event_id: randomUUID().replaceAll("-", ""),
    timestamp: report.at.epochMilliseconds / 1000,
    platform: client ? "javascript" : "node",
    level: "error",
    release: context.version,
    transaction: client ? (report.route ?? undefined) : report.where,
    tags: {
      surface: report.surface,
      plan: context.plan,
      language: context.language,
      household: context.household,
      ...(client ? { browser: report.browser, os: report.os } : {}),
    },
    ...(context.person === null ? {} : { user: { id: context.person } }),
    exception: {
      values: [
        {
          type: report.name,
          value: report.message,
          stacktrace: {
            frames: report.frames.toReversed().map((frame) => ({
              filename: frame.file,
              abs_path: frame.file,
              function: frame.function ?? undefined,
              lineno: frame.line ?? undefined,
              colno: frame.column ?? undefined,
            })),
          },
        },
      ],
    },
  };
}

/**
 * Sends one request and throws unless it's answered 2xx.
 *
 * @param url - Where to.
 * @param init - The request.
 * @param service - `umami` or `glitchtip`, for the failure's code.
 * @param fetcher - The fetch to use.
 * @throws SendFailure for a refusal or a failure to connect.
 * Network calls: the request, no redirects followed.
 */
async function post(
  url: string,
  init: RequestInit,
  service: string,
  fetcher: typeof fetch,
): Promise<void> {
  let response: Response;
  try {
    response = await fetcher(url, {
      ...init,
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new SendFailure("unreachable");
  }
  // Read and dropped: the answer's body says nothing the sender keeps.
  await response.arrayBuffer().catch(() => undefined);
  if (!response.ok) throw new SendFailure(`${service}_${String(response.status)}`);
}

/**
 * The sender's one row, made on first use.
 *
 * @param db - The database.
 * @returns The row.
 */
function senderRow(db: Db) {
  return db.reportSender.upsert({ where: { singleton: true }, create: {}, update: {} });
}

/** Options for {@link sendDueReports}; for tests. */
export interface SendOptions {
  readonly now?: Temporal.Instant;
  readonly fetch?: typeof fetch;
  readonly logger?: Logger;
}

/**
 * Sends what the outbox holds if a send is due: empties it while the household sends nothing, drops what's past the
 * caps, then sends the oldest reports, deleting each once it has gone, and backs off when a request fails.
 *
 * @param db - The database.
 * @param options - For tests: the time, the fetch, and a logger.
 * @returns What the run did.
 * Side effects: deletes outbox rows; writes the sender's row.
 * Network calls: `APP_TELEMETRY_URL`'s `/api/batch`, and `APP_TELEMETRY_DSN`'s envelope endpoint.
 */
export async function sendDueReports(db: Db, options: SendOptions = {}): Promise<SendOutcome> {
  const now = options.now ?? nowInstant();
  const fetcher = options.fetch ?? fetch;
  const url = reportsUrl();
  const household = await db.household.findFirst({
    select: { reportsOn: true, reportsAnsweredAt: true },
  });
  if (url === null || household === null || !reportsActive(household)) {
    await emptyOutbox(db);
    return "off";
  }
  const sender = await senderRow(db);
  if (
    sender.nextAttemptAt !== null &&
    Temporal.Instant.compare(toInstant(sender.nextAttemptAt), now) > 0
  ) {
    return "waiting";
  }
  await trimOutbox(db, now);
  const rows = await db.reportOutbox.findMany({ orderBy: { id: "asc" }, take: RUN_LIMIT });
  if (rows.length === 0) return "empty";

  const usage: { id: bigint; entry: UsageReport }[] = [];
  const errors: { id: bigint; entry: ErrorReport }[] = [];
  const dropped: bigint[] = [];
  const site = process.env.APP_TELEMETRY_SITE?.trim() ?? "";
  const glitchtip = glitchtipTarget(process.env.APP_TELEMETRY_DSN);
  for (const row of rows) {
    const parsed = reportSchema.safeParse(row.body);
    // A row another version wrote that this one can't read, or with nowhere set to go, is dropped, not sent.
    if (!parsed.success) dropped.push(row.id);
    else if (parsed.data.report.kind === "error") {
      if (glitchtip === null) dropped.push(row.id);
      else errors.push({ id: row.id, entry: parsed.data as ErrorReport });
    } else if (site === "") dropped.push(row.id);
    else usage.push({ id: row.id, entry: parsed.data as UsageReport });
  }
  if (dropped.length > 0) await db.reportOutbox.deleteMany({ where: { id: { in: dropped } } });

  try {
    // Grouped by browser and system, since a batch has one User-Agent.
    const groups = new Map<string, typeof usage>();
    for (const item of usage) {
      const { report } = item.entry;
      const key = userAgentFor(report.browser, report.os);
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    for (const [agent, group] of groups) {
      for (let start = 0; start < group.length; start += UMAMI_CHUNK) {
        const chunk = group.slice(start, start + UMAMI_CHUNK);
        await post(
          new URL("api/batch", url.endsWith("/") ? url : `${url}/`).toString(),
          {
            headers: { "content-type": "application/json", "user-agent": agent },
            body: JSON.stringify(
              umamiItems(
                chunk.map((item) => item.entry),
                site,
              ),
            ),
          },
          "umami",
          fetcher,
        );
        await db.reportOutbox.deleteMany({ where: { id: { in: chunk.map((item) => item.id) } } });
      }
    }
    for (const { id, entry } of errors) {
      if (glitchtip === null) break;
      const event = sentryEvent(entry);
      const header = { event_id: event.event_id, sent_at: now.toString() };
      await post(
        glitchtip.url,
        {
          headers: {
            "content-type": "application/x-sentry-envelope",
            "x-sentry-auth": `Sentry sentry_version=7, sentry_key=${glitchtip.key}, sentry_client=lantern/1`,
          },
          body: `${JSON.stringify(header)}\n${JSON.stringify({ type: "event" })}\n${JSON.stringify(event)}\n`,
        },
        "glitchtip",
        fetcher,
      );
      await db.reportOutbox.delete({ where: { id } });
    }
  } catch (error) {
    if (!(error instanceof SendFailure)) throw error;
    const failures = sender.failures + 1;
    const minutes = Math.min(BACKOFF_MAX_MINUTES, BACKOFF_FIRST_MINUTES * 2 ** (failures - 1));
    await db.reportSender.update({
      where: { singleton: true },
      data: {
        failures,
        errorCode: error.code,
        nextAttemptAt: fromInstant(now.add({ minutes })),
      },
    });
    options.logger?.warn({ code: error.code, failures }, "Sending reports failed");
    return "failed";
  }
  await db.reportSender.update({
    where: { singleton: true },
    data: { failures: 0, errorCode: null, nextAttemptAt: null, sentAt: fromInstant(now) },
  });
  return "sent";
}
