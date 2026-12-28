// updates.ts: the opt-in update check: whether a newer Lantern release is out than the one running.

// The worker reads the project's latest release twice a day while APP_UPDATE_CHECK_URL is set, or on the `next` channel
// the newest of its recent releases, betas included, and keeps the answer in the one update_check row; admins read
// that row, so no request waits on Gitea. Lantern never updates itself: the notice tells an admin how
// (docs/decisions/890-update-check.md, docs/decisions/1469-beta-releases.md).

import {
  Temporal,
  compareReleases,
  nowInstant,
  updateErrorCodeSchema,
  type Release,
  type UpdateStatus,
} from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { UnavailableError } from "../errors";
import type { UpdateCheck } from "../generated/prisma/client";
import {
  fetchLatestRelease,
  fetchNewestRelease,
  recentReleasesUrl,
} from "../integrations/gitea/releases";
import type { Logger } from "../logger";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/**
 * Hours between checks while they succeed. A release a few hours late doesn't matter, and an instance that many
 * households check isn't asked often.
 */
export const CHECK_HOURS = 12;

/** Minutes before the first retry after a failure; each further failure doubles it, up to a day. */
const FIRST_RETRY_MINUTES = 30;
const MAX_BACKOFF_MINUTES = 24 * 60;

/**
 * The environment the check reads: `APP_UPDATE_CHECK_URL`, `APP_UPDATE_CHECK_TOKEN` for a private repository, and
 * `APP_CHANNEL`, the release track the image was built for (`next` for a beta's, `stable` otherwise).
 */
export type UpdateEnv = Readonly<Record<string, string | undefined>>;

export interface UpdateCheckOptions {
  /** The environment; the process's by default. */
  readonly env?: UpdateEnv;
  readonly fetch?: typeof fetch;
  /** The current time; the real one by default. */
  readonly now?: Temporal.Instant;
  readonly logger?: Logger;
}

/** What a run did. */
export type UpdateCheckOutcome = "off" | "not_due" | "checked" | "failed";

/**
 * Reads the release a household is offered if a check is due: while `APP_UPDATE_CHECK_URL` is set, when nothing was
 * read from that address yet, or {@link CHECK_HOURS} after the last success (sooner while failing). On the `stable`
 * channel that's the latest release, never a beta; on `next`, the newest of the recent releases, betas included.
 * Without the address it forgets any earlier answer, so turning the check off leaves nothing behind.
 *
 * @param db - The database.
 * @param options - The environment (with the channel), the fetch, the time, and a logger for failures.
 * @returns What happened.
 * Network calls: one GET, when due: to `APP_UPDATE_CHECK_URL`, or on `next` to the releases list beside it. Side
 * effects: writes or deletes the update_check row, and publishes an `update` change notice whenever it does.
 */
export async function checkDueUpdate(
  db: Db,
  options: UpdateCheckOptions = {},
): Promise<UpdateCheckOutcome> {
  const env = options.env ?? process.env;
  const now = options.now ?? nowInstant();
  const address = checkAddress(env);
  const cached = await db.updateCheck.findFirst({ where: { singleton: true } });
  if (address === null) {
    if (cached !== null) {
      await db.$transaction(async (tx) => {
        await tx.updateCheck.deleteMany({});
        await publishChange(tx, ["update"]);
      });
    }
    return "off";
  }
  const { url, list } = address;
  // The row keeps the address read, so a change of channel counts as a new address and is read at once.
  const sameUrl = cached !== null && cached.url === url;
  if (sameUrl && toInstant(cached.nextAttemptAt).epochMilliseconds > now.epochMilliseconds) {
    return "not_due";
  }
  try {
    const read = list ? fetchNewestRelease : fetchLatestRelease;
    const release = await read(url, { token: env.APP_UPDATE_CHECK_TOKEN, fetch: options.fetch });
    const data = {
      url,
      version: release === null ? null : release.tag.replace(/^v/, ""),
      name: release?.name ?? null,
      notes: release?.notes ?? null,
      pageUrl: release?.url ?? null,
      publishedAt: release?.publishedAt == null ? null : fromInstant(release.publishedAt),
      checkedAt: fromInstant(now),
      errorCode: null,
      failures: 0,
      nextAttemptAt: fromInstant(now.add({ hours: CHECK_HOURS })),
    };
    await db.$transaction(async (tx) => {
      await tx.updateCheck.upsert({ where: { singleton: true }, create: data, update: data });
      await publishChange(tx, ["update"]);
    });
    return "checked";
  } catch (error) {
    if (!(error instanceof UnavailableError)) throw error;
    const errorCode = error.code ?? "update_unreachable";
    // Another repository's answer is no use here, so a new address starts the count again and drops the old one.
    const failures = sameUrl ? cached.failures + 1 : 1;
    const wait = Math.min(MAX_BACKOFF_MINUTES, FIRST_RETRY_MINUTES * 2 ** (failures - 1));
    const failed = { errorCode, failures, nextAttemptAt: fromInstant(now.add({ minutes: wait })) };
    await db.$transaction(async (tx) => {
      if (sameUrl) {
        // The release read before stays: a newer one known earlier is still out.
        await tx.updateCheck.update({ where: { singleton: true }, data: failed });
      } else {
        const data = { url, ...failed, ...EMPTY_RELEASE, checkedAt: null };
        await tx.updateCheck.upsert({ where: { singleton: true }, create: data, update: data });
      }
      // Admins read the error through GET /updates.
      await publishChange(tx, ["update"]);
    });
    options.logger?.warn(
      { code: errorCode, failures, retryInMinutes: wait },
      "Update check failed",
    );
    return "failed";
  }
}

const EMPTY_RELEASE = { version: null, name: null, notes: null, pageUrl: null, publishedAt: null };

/**
 * Where the update check stands, for admins: the running version, the latest release read, and whether it's newer.
 *
 * @param db - The database.
 * @param principal - Admins only.
 * @param options - The running version and the environment.
 * @param options.version - The running version: `APP_VERSION`, which the web build bakes in rather than reading at
 *   runtime, so the route passes it. `dev` by default.
 * @param options.env - The environment, whose address and channel name the address the worker read; the process's by
 *   default.
 * @returns The status (`UpdateStatus`).
 * @throws ForbiddenError for anyone but an admin.
 */
export async function getUpdateStatus(
  db: Db,
  principal: Principal,
  options: { readonly version?: string; readonly env?: UpdateEnv } = {},
): Promise<UpdateStatus> {
  authorize(principal, "settings.manage");
  const current = options.version ?? "dev";
  const url = checkAddress(options.env ?? process.env)?.url ?? null;
  const none = { current, latest: null, checkedAt: null, errorCode: null };
  if (url === null) return { status: "off", ...none };
  const row = await db.updateCheck.findFirst({ where: { singleton: true } });
  if (row?.url !== url) return { status: "unchecked", ...none };
  const latest = releaseOf(row);
  const errorCode = updateErrorCodeSchema.safeParse(row.errorCode).data ?? null;
  const checkedAt = row.checkedAt === null ? null : toInstant(row.checkedAt);
  const answer = { current, latest, checkedAt, errorCode };
  if (latest !== null && isNewerRelease(latest.version, current)) {
    return { status: "available", ...answer };
  }
  if (row.errorCode !== null) return { status: "unavailable", ...answer };
  return { status: "current", ...answer };
}

/**
 * Whether a release's version is newer than the running one, in `compareReleases`' order: a beta comes before its
 * release, so a household on 1.0.0-beta.2 is told about 1.0.0. Only releases compare: a build that isn't `X.Y.Z` or
 * `X.Y.Z-beta.N` (`dev`, a commit, a dry run) is never behind, whatever is out, since it was built from a branch.
 *
 * @param latest - The release's version, without the `v`.
 * @param running - `APP_VERSION`.
 * @returns True when both are releases' versions and `latest` comes after `running`.
 */
export function isNewerRelease(latest: string, running: string): boolean {
  return compareReleases(latest, running) === 1;
}

// The address the check reads, and whether it's a list of releases, or null while the check is off. Blank counts as
// unset, as `.env` writes an empty value. The `next` channel reads the releases list beside `releases/latest`; an
// address that names no list (it doesn't end in /releases/latest) is read as it is, so the check still works, though
// without betas. Any channel but `next` is `stable`, the image's default.
function checkAddress(env: UpdateEnv): { url: string; list: boolean } | null {
  const url = env.APP_UPDATE_CHECK_URL?.trim() ?? "";
  if (url === "") return null;
  const recent = env.APP_CHANNEL?.trim() === "next" ? recentReleasesUrl(url) : null;
  return recent === null ? { url, list: false } : { url: recent, list: true };
}

function releaseOf(row: UpdateCheck): Release | null {
  if (row.version === null) return null;
  return {
    version: row.version,
    name: row.name ?? row.version,
    notes: row.notes ?? "",
    url: row.pageUrl ?? "",
    publishedAt: row.publishedAt === null ? null : toInstant(row.publishedAt),
  };
}
