// calendars.ts: local calendars in Settings: create, rename, recolour, reorder, hide, and delete, and the default
// members an event on a calendar belongs to.

// Admins only; every write is audited and publishes a `calendar` notice (and an `event` one when events go with a
// calendar).

import {
  nowInstant,
  type Calendar,
  type CalendarUpdate,
  type NewCalendar,
  type NewHolidayCalendar,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import type { CalendarKind } from "../generated/prisma/client";
import { calendarInclude } from "../db/calendar";
import { fromInstant, toInstant } from "../db/dates";
import { serializable } from "../db/transaction";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { checkMembers } from "../members/check";
import { toCalendar } from "./events";
import { HOLIDAY_TYPES, OBSERVANCE_TYPE, assertHolidayPlace } from "./holidays";

/** What a client is told when a concurrent change made its own fail. */
const RETRY = "Someone else changed the calendars just now; try again.";
/** The kinds whose settings an admin can change; the virtual ones only show or hide. */
const VISIBLE_KINDS: CalendarKind[] = [
  "local",
  "feed",
  "holiday",
  "invited",
  "birthdays",
  "meals",
  "todos",
  "linked",
];

/**
 * Adds a local calendar, last in the order.
 *
 * @param db - The database client.
 * @param principal - Who is adding it; admins only.
 * @param input - The name, colour, visibility, and default members.
 * @returns The calendar.
 * @throws ForbiddenError `admin_only`; ValidationFailedError `unknown_member` for a default member that isn't an
 *   active member.
 *
 * Side effects: writes `calendar`, `calendar_default_member`, and `audit_log`; publishes a `calendar` notice.
 */
export async function createCalendar(
  db: Db,
  principal: Principal,
  input: NewCalendar,
): Promise<Calendar> {
  authorize(principal, "settings.manage");
  return serializable(db, RETRY, async (tx) => {
    const memberIds = await checkMembers(tx, input.defaultMemberIds);
    const last = await tx.calendar.aggregate({
      _max: { sortOrder: true },
      where: { deletedAt: null, kind: "local" },
    });
    const row = await tx.calendar.create({
      data: {
        name: input.name,
        color: input.color,
        visible: input.visible,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
        defaultMembers: { create: memberIds.map((memberId) => ({ memberId })) },
      },
      include: calendarInclude,
    });
    await recordAudit(tx, {
      principal,
      action: "calendar.create",
      entity: "calendar",
      entityId: row.id,
      diff: { name: row.name, color: row.color },
    });
    await publishChange(tx, ["calendar"], [row.id]);
    return toCalendar(row);
  });
}

/**
 * Adds a holiday calendar for a country, or a region of one (CAL-9), last among the holiday calendars. Its holidays
 * are computed when events are read; nothing else is stored.
 *
 * @param db - The database client.
 * @param principal - Who adds it; admins only.
 * @param input - The place, whether observances show, the name, colour, and usual members.
 * @returns The calendar.
 * @throws ForbiddenError `admin_only`; ValidationFailedError `unknown_country`, `unknown_region`, or `unknown_member`.
 *
 * Side effects: writes `calendar`, `calendar_default_member`, and `audit_log`; publishes `calendar` and `event`
 * notices, since its holidays appear at once.
 */
export async function createHolidayCalendar(
  db: Db,
  principal: Principal,
  input: NewHolidayCalendar,
): Promise<Calendar> {
  authorize(principal, "settings.manage");
  await assertHolidayPlace(input.country, input.region);
  return serializable(db, RETRY, async (tx) => {
    const memberIds = await checkMembers(tx, input.defaultMemberIds);
    const last = await tx.calendar.aggregate({
      _max: { sortOrder: true },
      where: { deletedAt: null, kind: "holiday" },
    });
    const row = await tx.calendar.create({
      data: {
        kind: "holiday",
        name: input.name,
        color: input.color,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
        holidayCountry: input.country,
        holidayRegion: input.region,
        holidayTypes: input.observances ? [...HOLIDAY_TYPES, OBSERVANCE_TYPE] : [...HOLIDAY_TYPES],
        defaultMembers: { create: memberIds.map((memberId) => ({ memberId })) },
      },
      include: calendarInclude,
    });
    await recordAudit(tx, {
      principal,
      action: "calendar.create",
      entity: "calendar",
      entityId: row.id,
      diff: { name: row.name, kind: "holiday", country: input.country, region: input.region },
    });
    await publishChange(tx, ["calendar", "event"], [row.id]);
    return toCalendar(row);
  });
}

/**
 * Changes a local, subscribed, or holiday calendar. `sortOrder` is the position wanted among the live calendars of its kind;
 * the calendar moves there and they are renumbered from 0, so the order has no gaps or ties whatever the client
 * sends. A subscription's events stay read-only; its name, colour, visibility, and usual members are Lantern's.
 *
 * @param db - The database client.
 * @param principal - Who is changing it; admins only.
 * @param id - The calendar's id.
 * @param patch - The fields to change.
 * @returns The calendar afterwards.
 * @throws ForbiddenError `admin_only`; NotFoundError for an unknown or deleted calendar;
 *   ValidationFailedError `unknown_member`, `read_only_calendar` for anything but `visible` on the birthdays, meals,
 *   or to-dos calendar (MEM-3, MEAL-5, LST-8), or `not_subscribed` for a sync interval on a calendar that isn't
 *   subscribed.
 *
 * Side effects: writes `calendar`, `calendar_default_member`, `calendar_feed` (the interval), and `audit_log`;
 * publishes a `calendar` notice (and an `event` notice when visibility or the default members change, since occurrences change with them).
 */
export async function updateCalendar(
  db: Db,
  principal: Principal,
  id: string,
  patch: CalendarUpdate,
): Promise<Calendar> {
  authorize(principal, "settings.manage");
  return serializable(db, RETRY, async (tx) => {
    const before = await findCalendar(tx, id, VISIBLE_KINDS);
    // The virtual calendars have nothing of their own to edit: their occurrences come from members, the plan, and
    // the to-do lists.
    const virtual =
      before.kind === "birthdays" || before.kind === "meals" || before.kind === "todos";
    if (virtual && Object.keys(patch).some((key) => key !== "visible")) {
      throw new ValidationFailedError(
        "The birthdays, meals, and to-dos calendars can only be shown or hidden.",
        "read_only_calendar",
      );
    }
    if (patch.syncIntervalMinutes !== undefined && before.kind !== "feed") {
      throw new ValidationFailedError(
        "Only a subscribed calendar has a sync interval.",
        "not_subscribed",
      );
    }
    const memberIds =
      patch.defaultMemberIds === undefined
        ? undefined
        : await checkMembers(tx, patch.defaultMemberIds);
    if (patch.syncIntervalMinutes !== undefined) {
      await setSyncInterval(tx, id, patch.syncIntervalMinutes);
    }
    await tx.calendar.update({
      where: { id },
      data: {
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(patch.color === undefined ? {} : { color: patch.color }),
        ...(patch.visible === undefined ? {} : { visible: patch.visible }),
        ...(memberIds === undefined
          ? {}
          : {
              defaultMembers: {
                deleteMany: {},
                create: memberIds.map((memberId) => ({ memberId })),
              },
            }),
      },
    });
    if (patch.sortOrder !== undefined) await moveCalendar(tx, id, before.kind, patch.sortOrder);
    const row = await findCalendar(tx, id, VISIBLE_KINDS);
    await recordAudit(tx, {
      principal,
      action: "calendar.update",
      entity: "calendar",
      entityId: id,
      diff: { fields: Object.keys(patch), name: row.name },
    });
    const entities =
      patch.visible !== undefined || patch.defaultMemberIds !== undefined
        ? (["calendar", "event"] as const)
        : (["calendar"] as const);
    await publishChange(tx, entities, [id]);
    return toCalendar(row);
  });
}

/**
 * Deletes a local calendar and its events, or unsubscribes from a subscribed one and removes its imported events
 * (CAL-5). Soft, like events: the rows stay for audit and feeds and stop appearing anywhere, and a deleted feed is
 * no longer synced. The last local calendar stays, so new events always have somewhere to go.
 *
 * @param db - The database client.
 * @param principal - Who is deleting it; admins only.
 * @param id - The calendar's id.
 * @throws ForbiddenError `admin_only`; NotFoundError; ConflictError `last_calendar`.
 *
 * Side effects: sets `deleted_at` on the calendar and its live events (bumping their sequence); writes
 * `audit_log`; publishes `calendar` and `event` notices.
 */
export async function deleteCalendar(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "settings.manage");
  await serializable(db, RETRY, async (tx) => {
    const row = await findCalendar(tx, id, ["local", "feed", "holiday", "invited"]);
    // New events need a local calendar to land on; a subscription can always go, and the Invited calendar too, which
    // the next invite makes again.
    const live = await tx.calendar.count({ where: { deletedAt: null, kind: "local" } });
    if (row.kind === "local" && live <= 1) {
      throw new ConflictError("The last calendar can't be deleted.", "last_calendar");
    }
    const now = fromInstant(nowInstant());
    await tx.calendar.update({ where: { id }, data: { deletedAt: now } });
    const events = await tx.event.updateMany({
      where: { calendarId: id, deletedAt: null },
      data: { deletedAt: now, sequence: { increment: 1 } },
    });
    await recordAudit(tx, {
      principal,
      action: "calendar.delete",
      entity: "calendar",
      entityId: id,
      diff: { name: row.name, events: events.count },
    });
    await publishChange(tx, ["calendar", "event"], [id]);
  });
}

/**
 * A live calendar of one of the kinds.
 *
 * @param tx - The transaction.
 * @param id - Its id.
 * @param kinds - The kinds allowed; local by default.
 * @returns The row with its default members.
 * @throws NotFoundError.
 */
async function findCalendar(tx: Tx, id: string, kinds: CalendarKind[] = ["local"]) {
  const row = await tx.calendar.findFirst({
    where: { id, deletedAt: null, kind: { in: kinds } },
    include: calendarInclude,
  });
  if (row === null) throw new NotFoundError("There is no such calendar.");
  return row;
}

/**
 * Puts a calendar at a position among the live calendars of its kind (local ones, or subscribed ones) and renumbers
 * them from 0.
 *
 * @param tx - The transaction.
 * @param id - The calendar to move.
 * @param kind - Its kind; it moves among these.
 * @param position - Where it goes; clamped to the end.
 */
async function moveCalendar(
  tx: Tx,
  id: string,
  kind: CalendarKind,
  position: number,
): Promise<void> {
  const rows = await tx.calendar.findMany({
    where: { deletedAt: null, kind },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  const others = rows.map((row) => row.id).filter((other) => other !== id);
  const index = Math.min(position, others.length);
  const ordered = [...others.slice(0, index), id, ...others.slice(index)];
  for (const [sortOrder, calendarId] of ordered.entries()) {
    await tx.calendar.update({ where: { id: calendarId }, data: { sortOrder } });
  }
}

/**
 * Sets a subscription's interval. A healthy feed's next sync moves to the new interval after its last attempt, so a
 * shorter one takes effect at once; a failing feed keeps its backoff, which grows from the new interval next time.
 *
 * @param tx - The transaction.
 * @param calendarId - The subscribed calendar.
 * @param minutes - The interval.
 *
 * Side effects: writes `calendar_feed`.
 */
async function setSyncInterval(tx: Tx, calendarId: string, minutes: number): Promise<void> {
  const feed = await tx.calendarFeed.findUniqueOrThrow({ where: { calendarId } });
  const from = feed.lastAttemptAt === null ? nowInstant() : toInstant(feed.lastAttemptAt);
  await tx.calendarFeed.update({
    where: { calendarId },
    data: {
      intervalMinutes: minutes,
      ...(feed.failures === 0 ? { nextSyncAt: fromInstant(from.add({ minutes })) } : {}),
    },
  });
}
