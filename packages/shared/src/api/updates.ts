// updates.ts: the opt-in update check: GET /api/v1/updates, what the worker last read from the project's Gitea Releases
// API, for admins.

import * as z from "zod";
import { instantSchema } from "../temporal";

/** Why the last check failed. */
export const UPDATE_ERROR_CODES = [
  "update_unreachable",
  "update_unauthorized",
  "update_bad_response",
] as const;

export const updateErrorCodeSchema = z.enum(UPDATE_ERROR_CODES);

/**
 * Where the check stands:
 * - `off`: no `APP_UPDATE_CHECK_URL`, so nothing is ever asked;
 * - `unchecked`: on, not read yet;
 * - `current`: the running version is the latest release, or newer, or the repository has none yet;
 * - `available`: a newer release is out;
 * - `unavailable`: the last check failed, and nothing earlier says a newer one is out.
 *
 * A build that isn't a release (`dev`, a commit) is never `available` (docs/decisions/890-update-check.md).
 */
export const UPDATE_STATUSES = ["off", "unchecked", "current", "available", "unavailable"] as const;

/** The latest release, as the Releases API names it. */
export const releaseSchema = z.object({
  /** The tag without its `v`: `1.2.0`. */
  version: z.string(),
  /** The release's title, often the tag itself. */
  name: z.string(),
  /** Its notes as written, Markdown from the release workflow; screens show them as text, never HTML. */
  notes: z.string(),
  /** The release's page on the Gitea instance. */
  url: z.string(),
  publishedAt: instantSchema.nullable(),
});

/** GET /updates. */
export const updateStatusSchema = z.object({
  status: z.enum(UPDATE_STATUSES),
  /** The running version, `APP_VERSION` as baked into the image (`dev` outside a release). */
  current: z.string(),
  /** The latest release read, or null before a check or while the repository has none. */
  latest: releaseSchema.nullable(),
  /** When the last check succeeded. */
  checkedAt: instantSchema.nullable(),
  /** The last check's failure, cleared by the next success. */
  errorCode: updateErrorCodeSchema.nullable(),
});

export type UpdateErrorCode = (typeof UPDATE_ERROR_CODES)[number];
export type UpdateStatusKind = (typeof UPDATE_STATUSES)[number];
export type Release = z.infer<typeof releaseSchema>;
export type UpdateStatus = z.infer<typeof updateStatusSchema>;
