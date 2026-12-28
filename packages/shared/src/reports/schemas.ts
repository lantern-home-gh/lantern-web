// schemas.ts: usage and error reports as the browser and phone app send them to their own server, and as the server
// keeps them for sending on, every field from a fixed shape.

// TEL-2 (#1871, SPEC Section 6.21; docs/decisions/1869-usage-reports.md). A client's report is a screen opened, a named
// event, or an error, with its surface and browser and system families. The server adds what only it knows (the
// version it runs, the plan, the household's language, its random report id, and the person's id hashed under
// APP_SECRET_KEY) before keeping it in the outbox. No field can hold a name, an address, an amount, or any text a
// person typed: strings are route patterns, scrubbed messages, or choices from fixed sets.
import * as z from "zod";
import { planSchema } from "../plan";
import { instantSchema } from "../temporal";
import { reportEventSchema } from "./events";
import { routePatternSchema, serverRoutePatternSchema } from "./route-pattern";
import { scrubMessage, MAX_REPORT_MESSAGE } from "./scrub";

/** Where a report comes from: the app in a browser, a wall display, or the phone app. */
export const REPORT_SURFACES = ["app", "display", "phone"] as const;

/** Browser families, from the User-Agent; anything else is `other`. */
export const BROWSER_FAMILIES = [
  "chrome",
  "safari",
  "firefox",
  "edge",
  "samsung",
  "other",
] as const;

/** Operating system families, from the User-Agent; anything else is `other`. */
export const OS_FAMILIES = [
  "ios",
  "android",
  "macos",
  "windows",
  "linux",
  "chromeos",
  "other",
] as const;

/** The most reports one batch carries. */
export const MAX_REPORT_BATCH = 50;

/** A worker job's name, as `JobDefinition` names it. */
const jobNameSchema = z
  .string()
  .regex(/^[a-z]+(?:-[a-z]+)*$/u, "Not a job's name")
  .max(60);

/** One stack frame: the file, the function, and where in it, never a frame's source or variables. */
export const reportFrameSchema = z.strictObject({
  file: z
    .string()
    .max(200)
    .regex(/^[^?#\s]*$/u, "A frame's file has no query string")
    .refine((file) => !file.includes("://"), "A frame's file names no web address"),
  function: z
    .string()
    .max(100)
    .refine((name) => !name.includes("://"), "A frame's function names no web address")
    .nullable(),
  line: z.int().min(0).nullable(),
  column: z.int().min(0).nullable(),
});

/** One stack frame. */
export type ReportFrame = z.infer<typeof reportFrameSchema>;

/** An error's message, as {@link scrubMessage} leaves it: refused when scrubbing would change it. */
export const reportMessageSchema = z
  .string()
  .max(MAX_REPORT_MESSAGE)
  .refine((message) => scrubMessage(message) === message, "The message isn't scrubbed");

/** What every client report carries: when, from which surface, and the browser's and system's families. */
const clientFields = {
  at: instantSchema,
  surface: z.enum(REPORT_SURFACES),
  browser: z.enum(BROWSER_FAMILIES),
  os: z.enum(OS_FAMILIES),
};

/** A report as the browser and the phone app send it to their own server (`POST /api/v1/reports`, #1873). */
export const clientReportSchema = z.discriminatedUnion("kind", [
  /** A screen opened, as its route pattern. */
  z.strictObject({ kind: z.literal("screen"), route: routePatternSchema, ...clientFields }),
  /** A named event from the fixed list, on the screen it happened on. */
  z.strictObject({
    kind: z.literal("event"),
    event: reportEventSchema,
    route: routePatternSchema.nullable(),
    ...clientFields,
  }),
  /** An uncaught error, on the screen it happened on. */
  z.strictObject({
    kind: z.literal("error"),
    name: z
      .string()
      .regex(/^[A-Za-z][A-Za-z0-9_.]*$/u, "Not an error's name")
      .max(60),
    message: reportMessageSchema,
    frames: z.array(reportFrameSchema).max(50),
    route: routePatternSchema.nullable(),
    ...clientFields,
  }),
]);

/** A client's report. */
export type ClientReport = z.infer<typeof clientReportSchema>;

/** A batch of client reports. */
export const clientReportBatchSchema = z.strictObject({
  reports: z.array(clientReportSchema).min(1).max(MAX_REPORT_BATCH),
});

/** A batch of client reports. */
export type ClientReportBatch = z.infer<typeof clientReportBatchSchema>;

/** The answer to `POST /api/v1/reports`: how many of the batch were kept, none while the household sends nothing. */
export const reportsResponseSchema = z.strictObject({ kept: z.int().min(0) });

/** The answer to `POST /api/v1/reports`. */
export type ReportsResponse = z.infer<typeof reportsResponseSchema>;

/** A person's id as reports carry it: an HMAC-SHA256, in hex (`reportPersonId` in `@app/core`). */
export const reportPersonIdSchema = z.string().regex(/^[0-9a-f]{64}$/u, "Not a hashed id");

/** What the server adds to every report before it's kept: nothing a client could set for itself. */
export const reportContextSchema = z.strictObject({
  /** The release or build the server runs, such as `1.0.0-beta.6` or `dev-<sha>`. */
  version: z
    .string()
    .regex(/^[0-9A-Za-z.+-]+$/u, "Not a version")
    .max(60),
  plan: planSchema,
  /** The household's language, a language subtag and an optional region, such as `en` or `en-GB`. */
  language: z
    .string()
    .regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/u, "Not a language")
    .max(6),
  /** The household's report id: random, made with the setting (TEL-1), from nothing else. */
  household: z.uuid(),
  /** The person's login id, or a display's device id, hashed; null for the server's own errors. */
  person: reportPersonIdSchema.nullable(),
});

/** What the server adds to every report. */
export type ReportContext = z.infer<typeof reportContextSchema>;

/** A server's own error: a route's 500 or a worker job that failed for good. */
export const serverErrorSchema = z.strictObject({
  kind: z.literal("error"),
  at: instantSchema,
  surface: z.literal("server"),
  name: z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9_.]*$/u, "Not an error's name")
    .max(60),
  message: reportMessageSchema,
  frames: z.array(reportFrameSchema).max(50),
  /** The route's pattern (`/api/v1/lists/:id`), or the job's name. */
  where: z.union([serverRoutePatternSchema, routePatternSchema, jobNameSchema]),
});

/** A server's own error. */
export type ServerError = z.infer<typeof serverErrorSchema>;

/** A report as the outbox keeps it: a client's or the server's own, with the server's context. */
export const reportSchema = z.strictObject({
  report: z.union([clientReportSchema, serverErrorSchema]),
  context: reportContextSchema,
});

/** A report as the outbox keeps it. */
export type Report = z.infer<typeof reportSchema>;
