// countdowns.ts: countdowns: days to a date, to an event's next occurrence, or to a member's next birthday.

// Stored with their target; the next date is worked out when read, in the household's zone, so a countdown to a series
// or a birthday rolls on by itself, and one whose event is gone stops showing.

import {
  Temporal,
  nowInstant,
  type Countdown,
  type CountdownTarget,
  type CountdownUpdate,
  type NewCountdown,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { calendarInclude, eventInclude, toCalendarRecord, toEventRecord } from "../db/calendar";
import { fromPlainDate, toPlainDate } from "../db/dates";
import { serializable } from "../db/transaction";
import { NotFoundError, ValidationFailedError } from "../errors";
import { getHouseholdIntl } from "../household/household";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { checkMembers } from "../members/check";
import { expandOccurrences } from "./expand";

const RETRY = "Someone else changed the countdowns just now; try again.";

/** How far ahead an event's next occurrence is looked for: the longest range the events API allows. */
const LOOKAHEAD_DAYS = 400;

const countdownInclude = {
  members: { select: { memberId: true } },
  birthdayMember: { select: { active: true, birthday: true } },
} as const;

type CountdownRow = Awaited<ReturnType<typeof findRows>>[number];

/**
 * The countdowns still to come, soonest first: those whose day is today or later. A countdown to a date that has
 * passed, to an event with no occurrence left in the next 400 days (or deleted), or to the birthday of someone no
 * longer in the household is left out.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household.
 * @param options - For tests: the moment to count from (now by default).
 * @param options.now - The moment.
 * @returns The countdowns with their next dates.
 * @throws ForbiddenError for a principal that can't read the household.
 */
export async function listCountdowns(
  db: Db,
  principal: Principal,
  options: { now?: Temporal.Instant } = {},
): Promise<Countdown[]> {
  authorize(principal, "records.read");
  const { timeZone } = await getHouseholdIntl(db);
  const now = options.now ?? nowInstant();
  const today = now.toZonedDateTimeISO(timeZone).toPlainDate();
  const countdowns: Countdown[] = [];
  for (const row of await findRows(db)) {
    const nextDate = await nextDateOf(db, row, today, timeZone);
    if (nextDate === null || Temporal.PlainDate.compare(nextDate, today) < 0) continue;
    countdowns.push(toCountdown(row, nextDate));
  }
  return countdowns.sort(
    (a, b) => Temporal.PlainDate.compare(a.nextDate, b.nextDate) || a.title.localeCompare(b.title),
  );
}

/**
 * Adds a countdown.
 *
 * @param db - The database client.
 * @param principal - Who adds it; anyone who may edit events.
 * @param input - The title, emoji, target, whether displays show it, and its members.
 * @returns The countdown.
 * @throws ForbiddenError; ValidationFailedError `past_date`, `unknown_event`, `no_next_occurrence` (nothing of the
 *   event within 400 days), `unknown_member`, or `no_birthday` (the member has no birthday to count to).
 *
 * Side effects: writes `countdown`, `countdown_member`, and `audit_log`; publishes a `countdown` notice.
 */
export async function createCountdown(
  db: Db,
  principal: Principal,
  input: NewCountdown,
): Promise<Countdown> {
  authorize(principal, "events.write");
  const today = await todayFor(db);
  const id = await serializable(db, RETRY, async (tx) => {
    const target = await resolveTarget(tx, input.target, today);
    const memberIds = await checkMembers(tx, input.memberIds);
    const row = await tx.countdown.create({
      data: {
        title: input.title,
        emoji: input.emoji,
        ...targetColumns(target),
        showOnDisplay: input.showOnDisplay,
        members: { create: memberIds.map((memberId) => ({ memberId })) },
      },
    });
    await recordAudit(tx, {
      principal,
      action: "countdown.create",
      entity: "countdown",
      entityId: row.id,
      diff: { title: input.title, target: target.kind },
    });
    await publishChange(tx, ["countdown"], [row.id]);
    return row.id;
  });
  return findCountdown(db, id);
}

/**
 * Changes a countdown.
 *
 * @param db - The database client.
 * @param principal - Who changes it; anyone who may edit events.
 * @param id - The countdown.
 * @param patch - The fields to change.
 * @returns The countdown afterwards.
 * @throws ForbiddenError; NotFoundError; ValidationFailedError as for {@link createCountdown}.
 *
 * Side effects: writes `countdown`, `countdown_member`, and `audit_log`; publishes a `countdown` notice.
 */
export async function updateCountdown(
  db: Db,
  principal: Principal,
  id: string,
  patch: CountdownUpdate,
): Promise<Countdown> {
  authorize(principal, "events.write");
  const today = await todayFor(db);
  await serializable(db, RETRY, async (tx) => {
    if ((await tx.countdown.count({ where: { id } })) === 0) {
      throw new NotFoundError("There is no such countdown.");
    }
    const target =
      patch.target === undefined ? undefined : await resolveTarget(tx, patch.target, today);
    const memberIds =
      patch.memberIds === undefined ? undefined : await checkMembers(tx, patch.memberIds);
    await tx.countdown.update({
      where: { id },
      data: {
        ...(patch.title === undefined ? {} : { title: patch.title }),
        ...(patch.emoji === undefined ? {} : { emoji: patch.emoji }),
        ...(patch.showOnDisplay === undefined ? {} : { showOnDisplay: patch.showOnDisplay }),
        ...(target === undefined ? {} : targetColumns(target)),
        ...(memberIds === undefined
          ? {}
          : {
              members: {
                deleteMany: {},
                create: memberIds.map((memberId) => ({ memberId })),
              },
            }),
      },
    });
    await recordAudit(tx, {
      principal,
      action: "countdown.update",
      entity: "countdown",
      entityId: id,
      diff: { fields: Object.keys(patch) },
    });
    await publishChange(tx, ["countdown"], [id]);
  });
  return findCountdown(db, id);
}

/**
 * Removes a countdown.
 *
 * @param db - The database client.
 * @param principal - Who removes it; anyone who may edit events.
 * @param id - The countdown.
 * @throws ForbiddenError; NotFoundError.
 *
 * Side effects: deletes from `countdown` and `countdown_member`; writes `audit_log`; publishes a `countdown` notice.
 */
export async function deleteCountdown(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "events.write");
  await serializable(db, RETRY, async (tx) => {
    const row = await tx.countdown.findUnique({ where: { id } });
    if (row === null) throw new NotFoundError("There is no such countdown.");
    await tx.countdown.delete({ where: { id } });
    await recordAudit(tx, {
      principal,
      action: "countdown.delete",
      entity: "countdown",
      entityId: id,
      diff: { title: row.title },
    });
    await publishChange(tx, ["countdown"], [id]);
  });
}

/**
 * The next day a countdown counts to, from today: the date itself; the first day of the event's first occurrence
 * starting today or later; or the member's birthday this year, or next year once it has passed (Feb 29 falls on
 * Feb 28 in other years, as on the calendar).
 *
 * @param db - The database client.
 * @param row - The countdown.
 * @param today - Today, in the household's zone.
 * @param timeZone - The household's zone.
 * @returns The day, or `null` when there is none.
 */
async function nextDateOf(
  db: Db | Tx,
  row: CountdownRow,
  today: Temporal.PlainDate,
  timeZone: string,
): Promise<Temporal.PlainDate | null> {
  if (row.targetDate !== null) return toPlainDate(row.targetDate);
  if (row.birthdayMember !== null) {
    if (!row.birthdayMember.active || row.birthdayMember.birthday === null) return null;
    return nextBirthday(toPlainDate(row.birthdayMember.birthday), today);
  }
  if (row.eventId === null) return null;
  return nextEventDate(db, row.eventId, today, timeZone);
}

/**
 * A birthday's next date on or after today.
 *
 * @param birthday - The date of birth.
 * @param today - Today.
 * @returns This year's birthday, or next year's once this year's has passed.
 */
export function nextBirthday(
  birthday: Temporal.PlainDate,
  today: Temporal.PlainDate,
): Temporal.PlainDate {
  const on = (year: number) =>
    Temporal.PlainDate.from(
      { year, month: birthday.month, day: birthday.day },
      { overflow: "constrain" },
    );
  const thisYear = on(today.year);
  return Temporal.PlainDate.compare(thisYear, today) >= 0 ? thisYear : on(today.year + 1);
}

async function nextEventDate(
  db: Db | Tx,
  eventId: string,
  today: Temporal.PlainDate,
  timeZone: string,
): Promise<Temporal.PlainDate | null> {
  const anchor = await db.event.findUnique({ where: { id: eventId } });
  if (anchor?.deletedAt !== null || anchor.hidden) return null;
  const [rows, calendar] = await Promise.all([
    db.event.findMany({
      where: { calendarId: anchor.calendarId, uid: anchor.uid, deletedAt: null },
      include: eventInclude,
    }),
    db.calendar.findFirst({
      where: { id: anchor.calendarId, deletedAt: null },
      include: calendarInclude,
    }),
  ]);
  if (calendar === null) return null;
  const start = today.toZonedDateTime(timeZone).toInstant();
  const occurrences = expandOccurrences(
    {
      events: rows.map(toEventRecord),
      calendars: new Map([[calendar.id, toCalendarRecord(calendar)]]),
      memberColors: new Map(),
      timeZone,
    },
    { start, end: start.add({ hours: 24 * LOOKAHEAD_DAYS }) },
  );
  for (const occurrence of occurrences) {
    const day = occurrence.when.allDay
      ? occurrence.when.startDate
      : occurrence.when.start.toZonedDateTimeISO(timeZone).toPlainDate();
    if (Temporal.PlainDate.compare(day, today) >= 0) return day;
  }
  return null;
}

/**
 * Checks a target and settles it: a date must be today or later, an event must have an occurrence ahead, and an
 * event's id becomes its series master's, so the countdown follows the series.
 *
 * @param tx - The transaction.
 * @param target - The target as asked for.
 * @param today - Today and the zone it is in.
 * @param today.date - Today, in the household's zone.
 * @param today.timeZone - The household's zone.
 * @returns The target to store.
 * @throws ValidationFailedError `past_date`, `unknown_event`, `no_next_occurrence`, `unknown_member`, or
 *   `no_birthday`.
 */
async function resolveTarget(
  tx: Tx,
  target: CountdownTarget,
  today: { date: Temporal.PlainDate; timeZone: string },
): Promise<CountdownTarget> {
  if (target.kind === "date") {
    if (Temporal.PlainDate.compare(target.date, today.date) < 0) {
      throw new ValidationFailedError("That day has already passed.", "past_date");
    }
    return target;
  }
  if (target.kind === "birthday") {
    const member = await tx.member.findFirst({ where: { id: target.memberId, active: true } });
    if (member === null) {
      throw new ValidationFailedError("There is no such member.", "unknown_member");
    }
    if (member.birthday === null) {
      throw new ValidationFailedError("That member has no birthday to count to.", "no_birthday");
    }
    return target;
  }
  const event = await tx.event.findFirst({ where: { id: target.eventId, deletedAt: null } });
  if (event === null) throw new ValidationFailedError("There is no such event.", "unknown_event");
  const master =
    event.recurrenceId === null
      ? event
      : ((await tx.event.findFirst({
          where: {
            calendarId: event.calendarId,
            uid: event.uid,
            recurrenceId: null,
            deletedAt: null,
          },
        })) ?? event);
  if ((await nextEventDate(tx, master.id, today.date, today.timeZone)) === null) {
    throw new ValidationFailedError(
      "That event doesn't happen again in the next 400 days.",
      "no_next_occurrence",
    );
  }
  return { kind: "event", eventId: master.id };
}

async function todayFor(db: Db): Promise<{ date: Temporal.PlainDate; timeZone: string }> {
  const { timeZone } = await getHouseholdIntl(db);
  return { date: nowInstant().toZonedDateTimeISO(timeZone).toPlainDate(), timeZone };
}

function targetColumns(target: CountdownTarget) {
  return {
    targetDate: target.kind === "date" ? fromPlainDate(target.date) : null,
    eventId: target.kind === "event" ? target.eventId : null,
    birthdayMemberId: target.kind === "birthday" ? target.memberId : null,
  };
}

function findRows(db: Db) {
  return db.countdown.findMany({ include: countdownInclude, orderBy: { createdAt: "asc" } });
}

async function findCountdown(db: Db, id: string): Promise<Countdown> {
  const row = await db.countdown.findUnique({ where: { id }, include: countdownInclude });
  if (row === null) throw new NotFoundError("There is no such countdown.");
  const today = await todayFor(db);
  const nextDate = await nextDateOf(db, row, today.date, today.timeZone);
  // Only a write racing this one (the event deleted meanwhile) gets here without a day ahead.
  if (nextDate === null) throw new NotFoundError("That countdown has nothing left to count to.");
  return toCountdown(row, nextDate);
}

function toCountdown(row: CountdownRow, nextDate: Temporal.PlainDate): Countdown {
  const target: CountdownTarget =
    row.targetDate !== null
      ? { kind: "date", date: toPlainDate(row.targetDate) }
      : row.birthdayMemberId !== null
        ? { kind: "birthday", memberId: row.birthdayMemberId }
        : { kind: "event", eventId: row.eventId ?? "" };
  return {
    id: row.id,
    title: row.title,
    emoji: row.emoji,
    target,
    showOnDisplay: row.showOnDisplay,
    memberIds: row.members.map((member) => member.memberId),
    nextDate,
  };
}
