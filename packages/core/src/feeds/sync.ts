// sync.ts: subscribed calendars: subscribing to a link, importing its events onto a read-only `feed` calendar, and
// keeping them in step: the worker's sync-feeds job syncs each feed when it is due, backing off after failures.

// The link is stored encrypted; nothing here runs unless an admin has subscribed.

import {
  Temporal,
  nowInstant,
  type Calendar,
  type FeedErrorCode,
  type MemberColor,
} from "@app/shared";
import { recordAudit } from "../audit";
import { calendarInclude, sameEventColumns, toEventColumns } from "../db/calendar";
import { fromInstant } from "../db/dates";
import { toCalendar } from "../calendar/events";
import { checkMembers } from "../members/check";
import { publishChange } from "../changes/notify";
import { decryptSecret, deriveKey, encryptSecret } from "../crypto";
import type { Db, Tx } from "../db";
import { NotFoundError, ValidationFailedError } from "../errors";
import type { Prisma } from "../generated/prisma/client";
import { getHouseholdIntl } from "../household/household";
import { uuidv7 } from "../ids";
import type { Logger } from "../logger";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { FeedError, NO_PREVIOUS_FETCH, fetchFeed, type FeedFetchOptions } from "./fetch";
import { parseFeed, type ParsedEvent } from "./parse";

/** The key purpose for feed links (crypto.ts derives a separate key per purpose from APP_SECRET_KEY). */
const KEY_PURPOSE = "calendar-feed-url";

/** How often a healthy feed is fetched (CAL-6); per feed in `interval_minutes`. */
export const DEFAULT_INTERVAL_MINUTES = 15;

/** The longest a failing feed waits before the next try. */
const MAX_BACKOFF_MINUTES = 24 * 60;

export interface SyncOptions extends FeedFetchOptions {
  /** The current time; the real one by default. */
  readonly now?: Temporal.Instant;
  /** APP_SECRET_KEY, which the link's encryption key comes from; the environment's by default. */
  readonly secret?: string;
  readonly logger?: Logger;
}

export interface NewSubscription {
  readonly name: string;
  readonly color: MemberColor;
  /** The calendar's link: an iCloud public calendar link, or any ICS or webcal address. */
  readonly link: string;
  readonly defaultMemberIds?: readonly string[];
}

/**
 * Subscribes to a calendar link: fetches it once, so a link that doesn't work is refused at once with its reason,
 * then creates the `feed` calendar, stores the link encrypted, and imports the events.
 *
 * @param db - The database.
 * @param principal - Who is subscribing; admins only.
 * @param input - The name, colour, link, and usual members.
 * @param options - The fetch, limits, time, and secret.
 * @returns The new calendar.
 * @throws ForbiddenError for anyone but an admin; ValidationFailedError with a feed error code (`not_found`,
 *   `not_calendar`, ...) when the link doesn't work; ValidationFailedError for unknown members.
 * Network calls: the link's server. Side effects: the calendar, its default members, the feed row, the events, an
 * audit entry (`calendar.subscribe`, with the link's host only), and change notices.
 */
export async function subscribeCalendar(
  db: Db,
  principal: Principal,
  input: NewSubscription,
  options: SyncOptions = {},
): Promise<Calendar> {
  authorize(principal, "settings.manage");
  const now = options.now ?? nowInstant();
  const key = deriveKey(options.secret ?? process.env.APP_SECRET_KEY ?? "", KEY_PURPOSE);
  let fetched;
  try {
    fetched = await fetchFeed(input.link, NO_PREVIOUS_FETCH, options);
  } catch (error) {
    throw asValidation(error);
  }
  if (!fetched.changed) {
    throw new ValidationFailedError("The link answered with nothing.", "not_calendar");
  }
  const { timeZone } = await getHouseholdIntl(db);
  let parsed;
  try {
    parsed = parseFeed(fetched.body, timeZone);
  } catch (error) {
    throw asValidation(error);
  }
  const row = await db.$transaction(async (tx) => {
    const memberIds = await checkMembers(tx, input.defaultMemberIds ?? []);
    const last = await tx.calendar.aggregate({
      _max: { sortOrder: true },
      where: { deletedAt: null, kind: "feed" },
    });
    const calendar = await tx.calendar.create({
      data: {
        kind: "feed",
        name: input.name,
        color: input.color,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
        defaultMembers: { create: memberIds.map((memberId) => ({ memberId })) },
        feed: {
          create: {
            urlEncrypted: encryptSecret(key, input.link.trim()),
            host: new URL(fetched.url).hostname,
            resolvedUrlEncrypted: encryptSecret(key, fetched.url),
            etag: fetched.etag,
            lastModified: fetched.lastModified,
            bodyHash: fetched.bodyHash,
            intervalMinutes: DEFAULT_INTERVAL_MINUTES,
            lastSyncedAt: fromInstant(now),
            lastAttemptAt: fromInstant(now),
            nextSyncAt: fromInstant(now.add({ minutes: DEFAULT_INTERVAL_MINUTES })),
          },
        },
      },
      include: calendarInclude,
    });
    await importEvents(tx, calendar.id, parsed.events, now);
    await recordAudit(tx, {
      principal,
      action: "calendar.subscribe",
      entity: "calendar",
      entityId: calendar.id,
      // The host only: the full link is a secret.
      diff: {
        name: calendar.name,
        host: new URL(fetched.url).hostname,
        events: parsed.events.length,
      },
    });
    await publishChange(tx, ["calendar", "event"], [calendar.id]);
    return calendar;
  });
  return toCalendar(row);
}

export type SyncOutcome = "unchanged" | "updated" | "failed" | "missing";

/**
 * Syncs one subscribed calendar now: fetches its link (conditionally) and, when the calendar changed, imports it.
 * A failure is recorded with its code and pushes the next try back: 15 minutes after the first, doubling up to a
 * day, so a dead link costs one request a day rather than ninety-six. A success clears it.
 *
 * @param db - The database.
 * @param calendarId - The feed calendar.
 * @param options - The fetch, limits, time, secret, and logger.
 * @returns What happened; `missing` when the calendar is gone or isn't a feed.
 * Network calls: the link's server. Side effects: the feed row's sync state; on a change, the calendar's events and
 * an `event` change notice; a `calendar` notice when a failure is recorded or a failing feed recovers, for the status
 * Settings shows.
 */
export async function syncFeed(
  db: Db,
  calendarId: string,
  options: SyncOptions = {},
): Promise<SyncOutcome> {
  const now = options.now ?? nowInstant();
  const feed = await db.calendarFeed.findFirst({
    where: { calendarId, calendar: { deletedAt: null, kind: "feed" } },
  });
  if (feed === null) return "missing";
  const key = deriveKey(options.secret ?? process.env.APP_SECRET_KEY ?? "", KEY_PURPOSE);
  const link = decryptSecret(key, feed.urlEncrypted);
  const resolvedUrl =
    feed.resolvedUrlEncrypted === null ? null : decryptSecret(key, feed.resolvedUrlEncrypted);
  try {
    const fetched = await fetchFeed(
      link,
      { resolvedUrl, etag: feed.etag, lastModified: feed.lastModified, bodyHash: feed.bodyHash },
      options,
    );
    const healthy = {
      resolvedUrlEncrypted: encryptSecret(key, fetched.url),
      etag: fetched.etag,
      lastModified: fetched.lastModified,
      lastSyncedAt: fromInstant(now),
      lastAttemptAt: fromInstant(now),
      nextSyncAt: fromInstant(now.add({ minutes: feed.intervalMinutes })),
      failures: 0,
      errorCode: null,
    };
    // Settings shows a failing feed's error until a notice says it's gone; a healthy feed's routine sync stays quiet.
    const recovered = feed.failures > 0 || feed.errorCode !== null;
    if (!fetched.changed) {
      await db.$transaction(async (tx) => {
        await tx.calendarFeed.update({ where: { calendarId }, data: healthy });
        if (recovered) await publishChange(tx, ["calendar"], [calendarId]);
      });
      return "unchanged";
    }
    const { timeZone } = await getHouseholdIntl(db);
    const parsed = parseFeed(fetched.body, timeZone);
    await db.$transaction(async (tx) => {
      const changed = await importEvents(tx, calendarId, parsed.events, now);
      await tx.calendarFeed.update({
        where: { calendarId },
        data: { ...healthy, bodyHash: fetched.bodyHash },
      });
      if (changed.length > 0) await publishChange(tx, ["event"], changed);
      if (recovered) await publishChange(tx, ["calendar"], [calendarId]);
    });
    return "updated";
  } catch (error) {
    if (!(error instanceof FeedError)) throw error;
    const failures = feed.failures + 1;
    const wait = Math.min(MAX_BACKOFF_MINUTES, feed.intervalMinutes * 2 ** (failures - 1));
    await db.$transaction(async (tx) => {
      await tx.calendarFeed.update({
        where: { calendarId },
        data: {
          failures,
          errorCode: error.code,
          lastAttemptAt: fromInstant(now),
          nextSyncAt: fromInstant(now.add({ minutes: wait })),
        },
      });
      // The status in Settings changed; the events didn't.
      await publishChange(tx, ["calendar"], [calendarId]);
    });
    options.logger?.warn(
      { calendarId, code: error.code, failures, retryInMinutes: wait },
      "Calendar sync failed",
    );
    return "failed";
  }
}

/**
 * "Sync now" (CAL-6): syncs one subscribed calendar at once, whatever its schedule.
 *
 * @param db - The database.
 * @param principal - Who is asking; admins only.
 * @param calendarId - The subscribed calendar.
 * @param options - As for {@link syncFeed}.
 * @returns The calendar afterwards, with its sync status.
 * @throws ForbiddenError for anyone but an admin; NotFoundError for an unknown, deleted, or local calendar.
 * Network calls and side effects: as {@link syncFeed}.
 */
export async function syncCalendarNow(
  db: Db,
  principal: Principal,
  calendarId: string,
  options: SyncOptions = {},
): Promise<Calendar> {
  authorize(principal, "settings.manage");
  if ((await syncFeed(db, calendarId, options)) === "missing") {
    throw new NotFoundError("There is no such subscribed calendar.");
  }
  const row = await db.calendar.findUniqueOrThrow({
    where: { id: calendarId },
    include: calendarInclude,
  });
  return toCalendar(row);
}

/**
 * Syncs every feed that is due, one after another. Each is claimed first by moving its next sync five minutes
 * ahead in one statement, so two workers (or a slow run overlapping the next minute's) never fetch the same feed
 * twice; the sync then sets the real next time.
 *
 * @param db - The database.
 * @param options - As for {@link syncFeed}.
 * @returns How many feeds were synced.
 */
export async function syncDueFeeds(db: Db, options: SyncOptions = {}): Promise<number> {
  const now = options.now ?? nowInstant();
  const claimed = await db.$queryRaw<{ calendar_id: string }[]>`
    UPDATE calendar_feed SET next_sync_at = ${fromInstant(now.add({ minutes: 5 }))}
    WHERE next_sync_at <= ${fromInstant(now)}
      AND calendar_id IN (SELECT id FROM calendar WHERE deleted_at IS NULL AND kind = 'feed')
    RETURNING calendar_id`;
  for (const { calendar_id: calendarId } of claimed) {
    try {
      await syncFeed(db, calendarId, { ...options, now });
    } catch (error) {
      // One feed's unexpected failure (a database error, say) mustn't stop the others; its claim lapses in five
      // minutes and it is tried again.
      options.logger?.error({ err: error, calendarId }, "Calendar sync crashed");
    }
  }
  return claimed.length;
}

/**
 * Makes the calendar's events match the feed: creates new ones, updates changed ones (bumping their sequence),
 * revives ones that came back, and soft-deletes ones that disappeared (CAL-7). Rows are matched by UID and
 * RECURRENCE-ID, so an event keeps its id, and so its local assignments, across syncs.
 *
 * @param tx - The transaction.
 * @param calendarId - The feed calendar.
 * @param events - The feed's events.
 * @param now - When it happens, for the deletions.
 * @param source - What new rows came from: a subscribed feed, or a linked household's shared calendar (LNK-2).
 * @returns The ids of the rows that changed.
 */
export async function importEvents(
  tx: Tx,
  calendarId: string,
  events: readonly ParsedEvent[],
  now: Temporal.Instant,
  source: "feed" | "linked" = "feed",
): Promise<string[]> {
  const existing = await tx.event.findMany({ where: { calendarId } });
  // A series someone hid stays hidden (CAL-7), including an override the feed adds to it later.
  const hiddenUids = new Set(existing.filter((row) => row.hidden).map((row) => row.uid));
  const keyOf = (uid: string, recurrenceId: string | null) => `${uid}\u0000${recurrenceId ?? ""}`;
  const byKey = new Map(existing.map((row) => [keyOf(row.uid, row.recurrenceId), row]));
  const seen = new Set<string>();
  const changed: string[] = [];
  const created: Prisma.EventCreateManyInput[] = [];
  for (const event of events) {
    const key = keyOf(event.uid, event.recurrenceId);
    seen.add(key);
    const columns = {
      title: event.title,
      description: event.description,
      location: event.location,
      ...toEventColumns({ when: event.when, rrule: event.rrule, exdates: event.exdates }),
    };
    const row = byKey.get(key);
    if (row === undefined) {
      const id = uuidv7();
      created.push({
        id,
        calendarId,
        uid: event.uid,
        recurrenceId: event.recurrenceId,
        source,
        hidden: hiddenUids.has(event.uid),
        ...columns,
      });
      changed.push(id);
      continue;
    }
    if (row.deletedAt === null && sameEventColumns(row, columns)) continue;
    await tx.event.update({
      where: { id: row.id },
      data: { ...columns, deletedAt: null, sequence: { increment: 1 } },
    });
    changed.push(row.id);
  }
  if (created.length > 0) await tx.event.createMany({ data: created });
  const gone = existing.filter(
    (row) => row.deletedAt === null && !seen.has(keyOf(row.uid, row.recurrenceId)),
  );
  if (gone.length > 0) {
    await tx.event.updateMany({
      where: { id: { in: gone.map((row) => row.id) } },
      data: { deletedAt: fromInstant(now) },
    });
    changed.push(...gone.map((row) => row.id));
  }
  return changed;
}

/**
 * A link that didn't work, as the 422 the subscribe route answers with.
 *
 * @param error - What the fetch or the parse threw.
 * @returns The validation error, its code the feed error code.
 */
function asValidation(error: unknown): unknown {
  if (!(error instanceof FeedError)) return error;
  return new ValidationFailedError(FEED_MESSAGES[error.code], error.code);
}

/** What the admin is told when a link doesn't work, by code; Settings shows its own words for these (#103). */
const FEED_MESSAGES: Readonly<Record<FeedErrorCode, string>> = {
  invalid_link:
    "That isn't a calendar link. Paste the link that starts with webcal:// or https://.",
  not_found:
    "Nothing is at that link. If it's an Apple calendar, check that Public Calendar is still on, and copy the link again.",
  forbidden: "That calendar needs a sign-in. Share it publicly and paste its public link.",
  unreachable: "Lantern can't reach that calendar's server.",
  timeout: "That calendar's server didn't answer in time.",
  too_large: "That calendar is too large to import.",
  not_calendar: "That link doesn't lead to a calendar file.",
  server_error: "That calendar's server had a problem. Lantern will try again.",
  rate_limited: "That calendar's server asked Lantern to slow down. Lantern will try again later.",
  private_address:
    "That link leads into a private network, which Lantern doesn't fetch from. To allow a calendar server on your own network, add its host to APP_ALLOW_PRIVATE_FETCH.",
};
