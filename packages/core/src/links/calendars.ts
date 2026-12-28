// calendars.ts: calendars shared between linked households: an admin choosing which local calendars a link shares,
// the worker pushing each one's events, signed, and the other side keeping them in a linked calendar.

// A push is the calendar's events whole, as the outbound feed writer renders them (series, overrides, and zones), and
// the receiver imports them by UID and RECURRENCE-ID as a feed's, so it keeps its own members and hidden series.

import { memberColorSchema, nowInstant, type MemberColor, type Temporal } from "@app/shared";
import * as z from "zod";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { KeysUnreadableError, NotFoundError, ValidationFailedError } from "../errors";
import { parseFeed } from "../feeds/parse";
import { importEvents } from "../feeds/sync";
import { getHouseholdIntl } from "../household/household";
import { renderFeed } from "../outbound/render";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { linkKeyState } from "./keys";
import { postLinked, recordPushOutcome, sendLinked, type LinkSendDeps } from "./send";

/** How often a healthy share is pushed with no change, to catch anything a push missed. */
const SWEEP_MINUTES = 15;

/** The longest wait between pushes while the other household fails. */
const MAX_BACKOFF_MINUTES = 4 * 60;

/** Where a linked household is told a calendar stopped, so it removes its copy. */
const REMOVE_PATH = "/api/v1/links/calendars/remove";

/** What a push carries: the sharing household's id for the calendar, its name and colour, and its events. */
export const sharedCalendarSchema = z.object({
  calendarId: z.uuid(),
  name: z.string().min(1).max(200),
  color: memberColorSchema,
  ics: z.string().max(2_000_000),
});

/** What an unshare carries: the calendar that stops. */
export const unsharedCalendarSchema = z.object({ calendarId: z.uuid() });

/**
 * Shares one of this household's local calendars with a link, repeatably. Its first push goes at the worker's next
 * minute.
 *
 * Side effects: creates the `link_share` row; audits `link.share_calendar`; publishes a `link` notice.
 *
 * @param db - The database client.
 * @param principal - A signed-in admin only (`household.export`), never a display, even with a PIN.
 * @param linkId - The link.
 * @param calendarId - The calendar: a live local one.
 * @throws ForbiddenError for anyone but a signed-in admin; NotFoundError for a link that doesn't exist;
 *   ValidationFailedError `not_shareable` for a calendar that isn't a live local one (feeds, holidays, and the rest
 *   are someone else's, or worked out).
 */
export async function shareCalendar(
  db: Db,
  principal: Principal,
  linkId: string,
  calendarId: string,
): Promise<void> {
  authorize(principal, "household.export");
  await db.$transaction(async (tx) => {
    if ((await tx.link.findUnique({ where: { id: linkId }, select: { id: true } })) === null) {
      throw new NotFoundError("There is no such link.");
    }
    const calendar = await tx.calendar.findFirst({
      where: { id: calendarId, kind: "local", deletedAt: null },
      select: { id: true },
    });
    if (calendar === null) {
      throw new ValidationFailedError("Only a local calendar can be shared.", "not_shareable");
    }
    const { count } = await tx.linkShare.createMany({
      data: [{ linkId, calendarId }],
      skipDuplicates: true,
    });
    if (count === 0) return;
    await recordAudit(tx, {
      principal,
      action: "link.share_calendar",
      entity: "link",
      entityId: linkId,
      diff: { calendarId },
    });
    await publishChange(tx, ["link"], [linkId]);
  });
}

/**
 * Stops sharing a calendar with a link, repeatably, and tells the other household so it removes its copy.
 *
 * Network calls: one signed POST to the other household's `/api/v1/links/calendars/remove`, its failure only
 * logged. Side effects: deletes the `link_share` row; audits `link.unshare_calendar`; publishes a `link` notice.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param linkId - The link.
 * @param calendarId - The calendar.
 * @param deps - The fetch, the time, and the secret.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function unshareCalendar(
  db: Db,
  principal: Principal,
  linkId: string,
  calendarId: string,
  deps: LinkSendDeps = {},
): Promise<void> {
  authorize(principal, "settings.manage");
  // Unsharing removes the share here and then tells the other household with a signed request, which would be lost.
  // While the link key can't be read (a restore under another key), nothing that the other household would have to
  // check is started: an admin puts the old key back or resets it first (#1947).
  if ((await linkKeyState(db, deps)) === "unreadable") throw new KeysUnreadableError("links");
  const link = await db.$transaction(async (tx) => {
    const { count } = await tx.linkShare.deleteMany({ where: { linkId, calendarId } });
    if (count === 0) return null;
    await recordAudit(tx, {
      principal,
      action: "link.unshare_calendar",
      entity: "link",
      entityId: linkId,
      diff: { calendarId },
    });
    await publishChange(tx, ["link"], [linkId]);
    return tx.link.findUnique({ where: { id: linkId } });
  });
  if (link === null) return;
  try {
    const answer = await sendLinked(
      db,
      {
        address: link.peerAddress,
        path: REMOVE_PATH,
        linkId: link.peerLinkId,
        body: { calendarId },
      },
      deps,
    );
    await answer.body?.cancel().catch(() => undefined);
  } catch {
    // The other household keeps its copy until its next unlink; nothing more is sent from here.
  }
}

/**
 * Pushes the shares that are due, one at a time: those whose sweep or backoff time has come, and healthy ones whose
 * calendar or events changed since their last push, so a change reaches the other household within a minute. A
 * share whose calendar was deleted tells the other household to remove its copy instead, and goes once it has.
 *
 * Network calls: one signed POST per share to the other household's `/api/v1/links/calendars`, or its
 * `/api/v1/links/calendars/remove`. Side effects: each share's last push, next push, and failure, or its deletion
 * once a removal went through; its link's last contact after a request that went through; a `link` notice after a
 * request that went through or a change of error.
 *
 * @param db - The database client.
 * @param deps - The fetch, the time, and the secret.
 * @returns How many were pushed or removed, and how many failed.
 */
export async function sendDueShares(
  db: Db,
  deps: LinkSendDeps = {},
): Promise<{ sent: number; failed: number; unreadable?: true }> {
  const now = deps.now ?? nowInstant();
  // A link key this APP_SECRET_KEY can't read signs nothing, so nothing is picked or marked failed (#1942).
  if ((await linkKeyState(db, deps)) === "unreadable") {
    return { sent: 0, failed: 0, unreadable: true };
  }
  const at = fromInstant(now);
  // A deleted calendar's share is due at once, as a change is, so its copy leaves within a minute; while the other
  // household fails, the removal waits out the same backoff a push does. A link waiting to be linked again sends
  // nothing: the other household would refuse this household's new key (#1938).
  const due = await db.$queryRaw<{ id: string }[]>`
    SELECT s.id FROM link_share s JOIN calendar c ON c.id = s.calendar_id JOIN link l ON l.id = s.link_id
    WHERE l.relink_needed_at IS NULL AND (s.next_send_at <= ${at}
      OR (s.failures = 0 AND (
        c.deleted_at IS NOT NULL
        OR (s.last_sent_at IS NOT NULL AND (
          c.updated_at > s.last_sent_at
          OR EXISTS (SELECT 1 FROM event e WHERE e.calendar_id = c.id AND e.updated_at > s.last_sent_at)
        ))
      )))`;
  const done = { sent: 0, failed: 0 };
  for (const { id } of due) {
    const share = await db.linkShare.findUnique({
      where: { id },
      include: { link: true, calendar: true },
    });
    // A link marked meanwhile (an admin's reset) is skipped: its peer would refuse the new key.
    if (share?.link.relinkNeededAt !== null) continue;
    const { calendarId } = share;
    const removing = share.calendar.deletedAt !== null;
    const ok = removing
      ? await postLinked(db, share.link, REMOVE_PATH, { calendarId }, { ...deps, now })
      : await postLinked(
          db,
          share.link,
          "/api/v1/links/calendars",
          {
            calendarId,
            name: share.calendar.name,
            color: share.calendar.color,
            ics: await renderFeed(
              db,
              {
                name: share.calendar.name,
                memberIds: null,
                includeImported: false,
                includeNotes: true,
                calendarIds: [calendarId],
              },
              { now },
            ),
          },
          { ...deps, now },
        );
    done[ok ? "sent" : "failed"] += 1;
    const failures = ok ? 0 : share.failures + 1;
    const minutes = ok
      ? SWEEP_MINUTES
      : Math.min(MAX_BACKOFF_MINUTES, SWEEP_MINUTES * 2 ** (failures - 1));
    const errorCode = ok ? null : "link_unreachable";
    // The share may have gone meanwhile (unshared or unlinked), so it's written with updateMany and deleteMany, which a
    // missing row doesn't fail.
    const { count } = await db.$transaction(async (tx) => {
      await recordPushOutcome(tx, share.linkId, {
        ok,
        errorChanged: errorCode !== share.errorCode,
        now,
      });
      if (removing && ok) return tx.linkShare.deleteMany({ where: { id } });
      return tx.linkShare.updateMany({
        where: { id },
        data: {
          failures,
          errorCode,
          nextSendAt: fromInstant(now.add({ minutes })),
          ...(ok ? { lastSentAt: at } : {}),
        },
      });
    });
    // Unshared while the push was on its way: the unshare's removal may have reached the other household first, and
    // the push then made a new copy there that nothing else would remove. Removing again is harmless, and is skipped
    // when the calendar was shared again meanwhile, since that share's push brings the copy up to date.
    if (
      count === 0 &&
      !removing &&
      (await db.linkShare.count({ where: { linkId: share.linkId, calendarId } })) === 0
    ) {
      await postLinked(db, share.link, REMOVE_PATH, { calendarId }, { ...deps, now });
    }
  }
  return done;
}

/**
 * A linked household's push: its calendar's events kept in this household's linked calendar for it, made the first
 * time, named "Garcia's Family" after the household and calendar, in the colour it chose then. The events are
 * imported as a feed's, by UID and RECURRENCE-ID, so each keeps its id, its members, and whether it's hidden.
 *
 * Side effects: creates the `linked` calendar the first time, and its events' rows; publishes `calendar` and `event`
 * notices.
 *
 * @param db - The database client.
 * @param linkId - This side's id for the link, from the verified request.
 * @param push - The calendar and its events.
 * @param now - The time.
 * @throws ValidationFailedError `invalid_calendar` for events that don't parse.
 */
export async function receiveSharedCalendar(
  db: Db,
  linkId: string,
  push: z.infer<typeof sharedCalendarSchema>,
  now: Temporal.Instant = nowInstant(),
): Promise<void> {
  const { timeZone } = await getHouseholdIntl(db);
  let events: ReturnType<typeof parseFeed>["events"];
  try {
    ({ events } = parseFeed(push.ics, timeZone));
  } catch {
    throw new ValidationFailedError("The calendar's events can't be read.", "invalid_calendar");
  }
  await db.$transaction(async (tx) => {
    const link = await tx.link.findUniqueOrThrow({ where: { id: linkId } });
    const calendar =
      (await tx.calendar.findFirst({
        where: { linkId, linkedRemoteId: push.calendarId, deletedAt: null },
      })) ??
      (await tx.calendar.create({
        data: {
          kind: "linked",
          linkId,
          linkedRemoteId: push.calendarId,
          name: `${link.peerName}'s ${push.name}`.slice(0, 200),
          color: push.color satisfies MemberColor,
        },
      }));
    const changed = await importEvents(tx, calendar.id, events, now, "linked");
    await publishChange(tx, ["calendar", "event"], [calendar.id, ...changed]);
  });
}

/**
 * Removes a link's linked calendars, or one of them, with their events, softly, as deleting a calendar does.
 *
 * Side effects: sets `deleted_at` on the calendars and their events; publishes `calendar` and `event` notices.
 *
 * @param tx - The transaction.
 * @param linkId - The link.
 * @param remoteId - The sharing household's id for one calendar; all of the link's without it.
 * @param now - The time.
 */
export async function removeLinkedCalendars(
  tx: Tx,
  linkId: string,
  remoteId: string | null,
  now: Temporal.Instant = nowInstant(),
): Promise<void> {
  const calendars = await tx.calendar.findMany({
    where: {
      linkId,
      deletedAt: null,
      ...(remoteId === null ? {} : { linkedRemoteId: remoteId }),
    },
    select: { id: true },
  });
  if (calendars.length === 0) return;
  const ids = calendars.map((calendar) => calendar.id);
  const at = fromInstant(now);
  await tx.event.updateMany({
    where: { calendarId: { in: ids }, deletedAt: null },
    data: { deletedAt: at },
  });
  // The link's id goes too, so the same calendar shared again later makes a new linked calendar.
  await tx.calendar.updateMany({
    where: { id: { in: ids } },
    data: { deletedAt: at, linkedRemoteId: null },
  });
  await publishChange(tx, ["calendar", "event"], ids);
}
