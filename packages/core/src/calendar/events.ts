// events.ts: the calendar's domain operations: calendars, occurrences for a range through the expander, and writes at
// every scope: one event, one occurrence, this and following, or the whole series.

// Every write is one serializable transaction with its audit row and change notice; deletes are soft, and edits to
// Lantern's own events bump the sequence for outbound feeds (an imported or invited event's stays its source's).
// Occurrences carry their members after keyword rules, and the household's holidays and birthdays.

import {
  Temporal,
  nowInstant,
  type Calendar,
  type CalendarEvent,
  type EventScopeQuery,
  type EventUpdate,
  type EventsQuery,
  type MemberColor,
  type NewEvent,
  type Occurrence,
  feedErrorCodeSchema,
  feedProviderOf,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import {
  calendarInclude,
  eventInclude,
  toCalendarRecord,
  toEventColumns,
  toEventRecord,
} from "../db/calendar";
import { fromInstant, toInstant, toPlainDate } from "../db/dates";
import type { Prisma } from "../generated/prisma/client";
import { serializable } from "../db/transaction";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { getHouseholdIntl } from "../household/household";
import { uuidv7 } from "../ids";
import { authorize } from "../permissions";
import { checkMembers } from "../members/check";
import type { Principal } from "../principal";
import { birthdayOccurrences } from "./birthdays";
import { loadMealEntries, mealOccurrences } from "./meals";
import { loadTodoItems, todoOccurrences } from "./todos";
import { expandOccurrences, occurrenceAt, occurrencesBefore } from "./expand";
import { canonicalOriginalStart, originalStartOf } from "./keys";
import { changedRuleAfterSplit, compareKeys, ruleAfterSplit, ruleEndingBefore } from "./scopes";
import type { CalendarRecord, EventRecord, InstantRange, OriginalStart, When } from "./types";
import { assertEventShape } from "./validate";
import { OBSERVANCE_TYPE, holidayOccurrences } from "./holidays";
import { loadRules, ruleAssigner } from "./rules";

/** What a client is told when a concurrent change made its own fail. */
const RETRY = "Someone else changed the calendar just now; try again.";

/**
 * The household's calendars, for the settings and the editor's picker.
 *
 * @param db - The database client.
 * @param principal - Who is asking; every member and display may.
 * @returns Local, subscribed, holiday, invited, birthday, meal, and to-do calendars that aren't deleted, in that order
 *   and then in sort order.
 * @throws ForbiddenError for a login without an active member.
 */
export async function listCalendars(db: Db, principal: Principal): Promise<Calendar[]> {
  authorize(principal, "records.read");
  const rows = await db.calendar.findMany({
    where: {
      deletedAt: null,
      kind: {
        in: ["local", "feed", "holiday", "invited", "birthdays", "meals", "todos", "linked"],
      },
    },
    // By kind in enum order (local, subscribed, holidays, invited, then the virtual ones), each in its own order.
    orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    include: calendarInclude,
  });
  return rows.map(toCalendar);
}

/**
 * A calendar row on the wire.
 *
 * @param row - The row with its default members.
 * @returns The calendar.
 */
export function toCalendar(
  row: Prisma.CalendarGetPayload<{ include: typeof calendarInclude }>,
): Calendar {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    color: row.color,
    visible: row.visible,
    sortOrder: row.sortOrder,
    defaultMemberIds: row.defaultMembers.map((member) => member.memberId),
    subscription:
      row.feed === null
        ? null
        : {
            host: row.feed.host,
            provider: feedProviderOf(row.feed.host),
            intervalMinutes: row.feed.intervalMinutes,
            lastSyncedAt: row.feed.lastSyncedAt === null ? null : toInstant(row.feed.lastSyncedAt),
            errorCode: feedErrorCodeSchema.nullable().catch(null).parse(row.feed.errorCode),
          },
    holiday:
      row.kind !== "holiday" || row.holidayCountry === null
        ? null
        : {
            country: row.holidayCountry,
            region: row.holidayRegion,
            observances: row.holidayTypes.includes(OBSERVANCE_TYPE),
          },
  };
}

/**
 * The occurrences in a range (CAL-4), expanded on the server so clients never run recurrence.
 *
 * @param db - The database client.
 * @param principal - Who is asking; every member and display may.
 * @param query - The half-open range and, optionally, the members to keep.
 * @returns Occurrences of visible calendars that overlap the range, in start order; with `members`, only those that
 *   include at least one of them.
 * @throws ForbiddenError for a login without an active member.
 */
export async function listOccurrences(
  db: Db,
  principal: Principal,
  query: EventsQuery,
): Promise<Occurrence[]> {
  authorize(principal, "records.read");
  const [calendarRows, memberRows, intl, rules, spanRows] = await Promise.all([
    db.calendar.findMany({ where: { deletedAt: null, visible: true }, include: calendarInclude }),
    db.member.findMany({
      where: { active: true },
      select: { id: true, name: true, color: true, birthday: true },
    }),
    getHouseholdIntl(db),
    loadRules(db),
    // The stored bounds are conservative, so this over-selects slightly and the expander filters exactly; the rest of
    // each series it touches follows through withWholeSeries.
    db.event.findMany({
      where: {
        deletedAt: null,
        hidden: false,
        spanStart: { lt: fromInstant(query.end) },
        OR: [{ spanEnd: null }, { spanEnd: { gt: fromInstant(query.start) } }],
      },
      include: eventInclude,
    }),
  ]);
  const calendars = new Map<string, CalendarRecord>(
    calendarRows.map((row) => [row.id, toCalendarRecord(row)]),
  );
  const eventRows = await withWholeSeries(db, spanRows, {
    calendarIds: new Set(calendars.keys()),
    range: { start: query.start, end: query.end },
    timeZone: intl.timeZone,
  });
  const memberColors = new Map<string, MemberColor>(memberRows.map((row) => [row.id, row.color]));
  const occurrences = expandOccurrences(
    {
      events: eventRows.map(toEventRecord),
      calendars,
      memberColors,
      timeZone: intl.timeZone,
      ruleMembers: ruleAssigner(rules),
    },
    { start: query.start, end: query.end },
  );
  // Birthdays are virtual (MEM-3): expanded from the members while their calendar is visible.
  const birthdaysCalendar = calendarRows.find((row) => row.kind === "birthdays");
  const birthdays =
    birthdaysCalendar === undefined
      ? []
      : birthdayOccurrences(
          memberRows.map((row) => ({
            ...row,
            birthday: row.birthday === null ? null : toPlainDate(row.birthday),
          })),
          birthdaysCalendar.id,
          { start: query.start, end: query.end },
          intl.timeZone,
        );
  // Holidays are virtual too (CAL-9): computed for the visible holiday calendars.
  const holidays = await holidayOccurrences(
    calendarRows.flatMap((row) =>
      row.kind === "holiday" && row.holidayCountry !== null
        ? [
            {
              id: row.id,
              country: row.holidayCountry,
              region: row.holidayRegion,
              types: row.holidayTypes,
              color: row.color,
              defaultMemberIds: row.defaultMembers.map((member) => member.memberId),
            },
          ]
        : [],
    ),
    { start: query.start, end: query.end },
    intl,
    memberColors,
  );
  // Meals are virtual as well (MEAL-5): the plan's meals in shown slots, while the Meals calendar is visible.
  const mealsCalendar = calendarRows.find((row) => row.kind === "meals");
  const meals =
    mealsCalendar === undefined
      ? []
      : mealOccurrences(
          await loadMealEntries(db, { start: query.start, end: query.end }, intl.timeZone),
          mealsCalendar.id,
        );
  // Dated to-dos too (LST-8): the unchecked ones due in the range, while the To-dos calendar is visible.
  const todosCalendar = calendarRows.find((row) => row.kind === "todos");
  const todos =
    todosCalendar === undefined
      ? []
      : todoOccurrences(
          await loadTodoItems(db, { start: query.start, end: query.end }, intl.timeZone),
          todosCalendar.id,
          { start: query.start, end: query.end },
          intl.timeZone,
        );
  const wanted = query.members === undefined ? null : new Set(query.members);
  return [...occurrences, ...birthdays, ...holidays, ...meals, ...todos]
    .filter((occurrence) => wanted === null || occurrence.memberIds.some((id) => wanted.has(id)))
    .map((occurrence) => ({ ...occurrence, memberIds: [...occurrence.memberIds] }));
}

/** An event row as {@link eventInclude} reads it. */
type EventRow = Prisma.EventGetPayload<{ include: typeof eventInclude }>;

/**
 * Adds the rest of every series a range query touched that can change what the range shows, so the expander has a
 * master together with the overrides it needs.
 *
 * Rows are picked by their own stored span, and an override's span is its moved time alone (`spanOf` with no rule), so
 * a range can hold a master without the override that moved one of its occurrences away, or an override without its
 * master. Without the override, the expander yields the moved occurrence again at its original slot; without the
 * master, the override comes back as a lone event under its own id, `recurring: false`, and a delete sent without a
 * scope takes the whole series (#1334). Single events have no other rows, so only masters and overrides are looked up,
 * and only in visible calendars, since the expander drops the rest.
 *
 * An override found brings its master. A master found brings only the overrides whose original start can fall in the
 * range ({@link originalStartsReaching}), not every override the series has ever had, which an open-ended series
 * would otherwise reload on every read and every minute's reminders. That bound is enough: an override whose moved
 * time is in the range is in the span query's rows already, and any other override matters only for skipping its
 * original slot, which can overlap the range only from an original start inside the bound.
 *
 * @param db - The database client.
 * @param rows - The live, unhidden rows the span query found.
 * @param scope - Where to look.
 * @param scope.calendarIds - The visible calendars; rows of others bring nothing.
 * @param scope.range - The range read.
 * @param scope.timeZone - The household zone, for all-day day boundaries.
 * @returns Those rows, then the other live, unhidden rows of the same series (same calendar and uid) described above.
 *   A series is hidden on all of its rows or none (CAL-7), so leaving hidden rows out never splits one.
 */
async function withWholeSeries(
  db: Db,
  rows: readonly EventRow[],
  scope: { calendarIds: ReadonlySet<string>; range: InstantRange; timeZone: string },
): Promise<EventRow[]> {
  const seriesOf = (row: EventRow) => `${row.calendarId}/${row.uid}`;
  const mastersFound = new Set(
    rows.filter((row) => row.recurrenceId === null).map((row) => seriesOf(row)),
  );
  const lookups = new Map<string, Prisma.EventWhereInput>();
  for (const row of rows) {
    if (!scope.calendarIds.has(row.calendarId)) continue;
    const series = seriesOf(row);
    if (row.recurrenceId !== null) {
      if (mastersFound.has(series) || lookups.has(series)) continue;
      lookups.set(series, { calendarId: row.calendarId, uid: row.uid, recurrenceId: null });
    } else if (row.rrule !== null) {
      lookups.set(series, {
        calendarId: row.calendarId,
        uid: row.uid,
        recurrenceId: originalStartsReaching(toEventRecord(row).when, scope.range, scope.timeZone),
      });
    }
  }
  if (lookups.size === 0) return [...rows];
  const others = await db.event.findMany({
    where: { deletedAt: null, hidden: false, OR: [...lookups.values()] },
    include: eventInclude,
  });
  const seen = new Set(rows.map((row) => row.id));
  return [...rows, ...others.filter((row) => !seen.has(row.id))];
}

/**
 * The original starts of a series' occurrences that can overlap a range, as a filter on override keys.
 *
 * An occurrence overlaps the range when its original start is before the range's end and later than the range's
 * start less the master's length, so the keys run from there to the range's end. Timed occurrences keep the master's
 * exact length (the expander adds it as a duration, so a DST change doesn't stretch them), and all-day ones its days
 * from the household zone's midnights. The filter compares text: every key of one series has the same shape, all UTC
 * instants or all dates, so text order is time order (as the offline queue's `removeOptimistic` relies on too), except
 * between keys within one second, which the day of slack either side keeps clear of the bounds.
 *
 * @param when - The master's time.
 * @param range - The range read.
 * @param timeZone - The household zone, whose midnights bound all-day occurrences.
 * @returns A `gte`/`lte` filter on `recurrenceId`.
 */
function originalStartsReaching(
  when: When,
  range: InstantRange,
  timeZone: string,
): Prisma.StringNullableFilter {
  if (when.allDay) {
    const { days } = when.startDate.until(when.endDate, { largestUnit: "days" });
    const first = range.start.toZonedDateTimeISO(timeZone).toPlainDate().subtract({ days });
    const last = range.end.toZonedDateTimeISO(timeZone).toPlainDate();
    return {
      gte: first.subtract({ days: 1 }).toString(),
      lte: last.add({ days: 1 }).toString(),
    };
  }
  const day = Temporal.Duration.from({ hours: 24 });
  const first = range.start.subtract(when.start.until(when.end)).subtract(day);
  const last = range.end.add(day);
  return {
    gte: first.toString({ smallestUnit: "second" }),
    lte: last.toString({ smallestUnit: "second" }),
  };
}

/**
 * One event row.
 *
 * @param db - The database client.
 * @param principal - Who is asking; every member and display may.
 * @param id - The row's id.
 * @returns The event.
 * @throws NotFoundError for an unknown or deleted id; ForbiddenError for a login without an active member.
 */
export async function getEvent(db: Db, principal: Principal, id: string): Promise<CalendarEvent> {
  authorize(principal, "records.read");
  const record = toEventRecord(await findEvent(db, id));
  return toEvent(record, record.exdates.length + (await countOverrides(db, record)));
}

/**
 * The hidden events of a subscribed calendar (CAL-7), for Settings to list and show again: each series once, by its
 * master (or by an override, for one without), in title order.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household.
 * @param calendarId - The calendar.
 * @returns The hidden series and single events.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted calendar.
 */
export async function listHiddenEvents(
  db: Db,
  principal: Principal,
  calendarId: string,
): Promise<CalendarEvent[]> {
  authorize(principal, "records.read");
  const calendar = await db.calendar.findFirst({ where: { id: calendarId, deletedAt: null } });
  if (calendar === null) throw new NotFoundError("There is no such calendar.");
  const rows = await db.event.findMany({
    where: { calendarId, hidden: true, deletedAt: null },
    include: eventInclude,
    orderBy: [{ title: "asc" }, { id: "asc" }],
  });
  // A series is hidden on every row (CAL-7), so its master is here with its overrides; an override without a live
  // master (a lone occurrence) stands for its uid, once.
  const listed = new Set(rows.filter((row) => row.recurrenceId === null).map((row) => row.uid));
  const series = rows.filter((row) => {
    if (row.recurrenceId === null) return true;
    if (listed.has(row.uid)) return false;
    listed.add(row.uid);
    return true;
  });
  return Promise.all(
    series.map(async (row) => {
      const record = toEventRecord(row);
      return toEvent(record, record.exdates.length + (await countOverrides(db, record)));
    }),
  );
}

/**
 * Creates an event or a series.
 *
 * @param db - The database client.
 * @param principal - Who is creating it; admins, adults, and displays allowed to edit events.
 * @param input - The event. Without `calendarId`, the first visible local calendar; with `memberIds`, the members
 *   are assigned by hand (CAL-2).
 * @returns The event as stored.
 * @throws ForbiddenError; ValidationFailedError for a shape the calendar refuses (`end_before_start`,
 *   `invalid_rrule`, `unknown_calendar`, `unknown_member`); ConflictError `exists` for an id already in use and
 *   `no_calendar` when the household has no calendar to put it on.
 *
 * Side effects: writes `event`, `event_member`, and `audit_log`; publishes an `event` change notice.
 */
export async function createEvent(
  db: Db,
  principal: Principal,
  input: NewEvent,
): Promise<CalendarEvent> {
  authorize(principal, "events.write");
  const shape = { when: input.when, rrule: input.rrule ?? null, recurrenceId: null, exdates: [] };
  assertEventShape(shape);
  return serializable(db, RETRY, async (tx) => {
    const calendar = await resolveCalendar(tx, input.calendarId);
    const memberIds =
      input.memberIds === undefined ? undefined : await checkMembers(tx, input.memberIds);
    const id = input.id ?? uuidv7();
    if (input.id !== undefined) {
      const existing = await tx.event.findUnique({ where: { id }, select: { id: true } });
      if (existing !== null) {
        throw new ConflictError("An event with this id already exists.", "exists");
      }
    }
    const row = await tx.event.create({
      data: {
        id,
        calendarId: calendar.id,
        // Stable for outbound feeds (CAL-12) and unique by construction.
        uid: `${id}@lantern`,
        title: input.title,
        description: input.description ?? null,
        location: input.location ?? null,
        ...toEventColumns(shape),
        membersManual: memberIds !== undefined,
        members: { create: (memberIds ?? []).map((memberId) => ({ memberId })) },
      },
      include: eventInclude,
    });
    await recordAudit(tx, {
      principal,
      action: "event.create",
      entity: "event",
      entityId: id,
      diff: { title: row.title, calendarId: row.calendarId, allDay: row.allDay, rrule: row.rrule },
    });
    await publishChange(tx, ["event"], [id]);
    return toEvent(toEventRecord(row), 0);
  });
}

/** Which occurrences a change applies to, as the routes pass it. */
export type EventScope = EventScopeQuery;

/** A scope that names one occurrence: its key and its time from the rule. */
interface OccurrenceScope {
  readonly kind: "this" | "following";
  readonly key: OriginalStart;
  readonly base: When;
}

/** A scope resolved against the series: which rows it touches. */
type ResolvedScope = { readonly kind: "all" } | OccurrenceScope;

/**
 * Changes an event, one occurrence of a series, this and the following occurrences, or the whole series (CAL-4).
 *
 * - `all`: the master changes. A new time or rule clears the series' exceptions (overrides and EXDATEs), as
 *   Google Calendar does, because their keys describe the old occurrences; a change to the title, notes, location,
 *   or members keeps them, and overrides keep their own values (except an imported series' members, which reach its
 *   overrides).
 * - `this`: an override row for the occurrence (`recurrence_id` = its key), created, updated, or brought back when
 *   an earlier one was cleared; its `rrule` is always empty, it stays on the series' calendar, and it may be all-day
 *   in a timed series or timed in an all-day one.
 * - `following`: the series ends just before the occurrence (UNTIL replaces COUNT) and a new series with a new uid
 *   starts at it. Overrides and EXDATEs from the occurrence on move to the new series when the time and rule are
 *   unchanged (a time equal to the occurrence's from the rule, or the series' own rule, is no change), and are dropped
 *   otherwise, since their keys would no longer match. Moving, the occurrence's own override takes the change too.
 *
 * @param db - The database client.
 * @param principal - Who is changing it; admins, adults, and displays allowed to edit events.
 * @param id - The series master's id (an override's id resolves to its series).
 * @param patch - The fields to change. `memberIds: null` returns the event to the calendar's defaults.
 * @param scope - Which occurrences; `this` and `following` name one by its original start. On a single event, or
 *   `following` on a series' first occurrence, every scope means `all`.
 * @returns The row the change landed on (the master, the override, or the new series), with its sequence bumped
 *   for a local event (an imported one keeps its source's).
 * @throws NotFoundError; ForbiddenError; ValidationFailedError (`invalid_instance` for a key that isn't one of the
 *   series' kind, `unknown_instance` for one the rule never yields) and ConflictError as for {@link createEvent}.
 *
 * Side effects: writes `event`, `event_member`, and `audit_log`; publishes an `event` change notice.
 */
export async function updateEvent(
  db: Db,
  principal: Principal,
  id: string,
  patch: EventUpdate,
  scope: EventScope = { scope: "all" },
): Promise<CalendarEvent> {
  authorize(principal, "events.write");
  return serializable(db, RETRY, async (tx) => {
    const master = await findMaster(tx, id);
    assertWritable(master, patch, scope);
    const resolved = await resolveScope(tx, master, scope);
    switch (resolved.kind) {
      case "this":
        return updateOccurrence(tx, principal, master, resolved, patch);
      case "following":
        return splitSeries(tx, principal, master, resolved, patch);
      case "all":
        return updateSeries(tx, principal, master, patch);
    }
  });
}

/**
 * Deletes an event, one occurrence, this and the following occurrences, or the whole series with its overrides
 * (CAL-4). Soft: the rows stay for feeds and audit, and stop appearing anywhere. One occurrence becomes an EXDATE on
 * the master (its override, if any, is deleted); `following` ends the series before the occurrence and deletes
 * the overrides from it on.
 *
 * @param db - The database client.
 * @param principal - Who is deleting it (`records.delete`): admins, adults, and a display with an adult's PIN.
 * @param id - The series master's id (an override's id resolves to its series).
 * @param scope - Which occurrences, as for {@link updateEvent}.
 * @throws NotFoundError for an unknown or already deleted id; ForbiddenError; ValidationFailedError for a bad
 *   instance.
 *
 * Side effects: sets `deleted_at` on the rows or rewrites the master's rule and EXDATEs, bumps sequences; writes
 * `audit_log`; publishes an `event` change notice.
 */
export async function deleteEvent(
  db: Db,
  principal: Principal,
  id: string,
  scope: EventScope = { scope: "all" },
): Promise<void> {
  // records.delete, not events.write: a display's no-PIN toggle lets it add and change events, never delete them (MEM-1).
  authorize(principal, "records.delete");
  await serializable(db, RETRY, async (tx) => {
    const master = await findMaster(tx, id);
    assertWritable(master);
    const resolved = await resolveScope(tx, master, scope);
    const now = fromInstant(nowInstant());
    const { allDay } = master.when;
    if (resolved.kind === "all") {
      await tx.event.updateMany({
        where: { calendarId: master.calendarId, uid: master.uid, deletedAt: null },
        data: { deletedAt: now, sequence: { increment: 1 } },
      });
    } else if (resolved.kind === "this") {
      const exdates = master.exdates.includes(resolved.key)
        ? master.exdates
        : [...master.exdates, resolved.key];
      await tx.event.update({
        where: { id: master.id },
        data: {
          ...toEventColumns({ when: master.when, rrule: master.rrule, exdates }),
          sequence: { increment: 1 },
        },
      });
      await tx.event.updateMany({
        where: seriesOverrides(master, { recurrenceId: resolved.key }),
        data: { deletedAt: now, sequence: { increment: 1 } },
      });
    } else {
      const rrule = ruleEndingBefore(master.rrule ?? "", resolved.key, allDay);
      await tx.event.update({
        where: { id: master.id },
        data: {
          ...toEventColumns({
            when: master.when,
            rrule,
            exdates: master.exdates.filter((key) => compareKeys(key, resolved.key, allDay) < 0),
          }),
          sequence: { increment: 1 },
        },
      });
      const later = await overridesFrom(tx, master, resolved.key);
      if (later.length > 0) {
        await tx.event.updateMany({
          where: { id: { in: later } },
          data: { deletedAt: now, sequence: { increment: 1 } },
        });
      }
    }
    await recordAudit(tx, {
      principal,
      action: "event.delete",
      entity: "event",
      entityId: master.id,
      diff: {
        scope: resolved.kind,
        ...(resolved.kind === "all" ? {} : { instance: resolved.key }),
      },
    });
    await publishChange(tx, ["event"], [master.id]);
  });
}

/**
 * The whole-series change (`all`).
 *
 * @param tx - The transaction.
 * @param principal - Who is changing it.
 * @param master - The series master, or a single event.
 * @param patch - The fields to change.
 * @returns The master as stored.
 */
async function updateSeries(
  tx: Tx,
  principal: Principal,
  master: EventRecord,
  patch: EventUpdate,
): Promise<CalendarEvent> {
  const when = patch.when ?? master.when;
  const rrule = patch.rrule === undefined ? master.rrule : patch.rrule;
  // The exceptions' keys name occurrences of the old time and rule; after either changes they'd point at nothing,
  // so they go, as in Google Calendar. Anything else keeps them, overrides included.
  const timeChanged = patch.when !== undefined && !sameWhen(patch.when, master.when);
  const ruleChanged = patch.rrule !== undefined && patch.rrule !== master.rrule;
  const clearExceptions = timeChanged || ruleChanged;
  const exdates: readonly OriginalStart[] = clearExceptions ? [] : master.exdates;
  assertEventShape({ when, rrule, recurrenceId: null, exdates });
  const calendar =
    patch.calendarId === undefined || patch.calendarId === master.calendarId
      ? null
      : await resolveCalendar(tx, patch.calendarId);
  const memberIds =
    patch.memberIds === undefined || patch.memberIds === null
      ? patch.memberIds
      : await checkMembers(tx, patch.memberIds);
  // An imported event's sequence belongs to its import, and an invited one's is the organizer's: the inbox applies an
  // update only when its SEQUENCE is higher (EML-3), so raising it here for a change of members or hiding (all
  // `assertWritable` lets through) would make the organizer's next update look old and be dropped. Neither change
  // alters what outbound feeds write for the event (members aren't written, and a hidden event leaves the feed), so
  // only Lantern's own events need the bump.
  const ownEvent = master.source === "local";
  const row = await tx.event.update({
    where: { id: master.id },
    data: {
      ...(calendar === null ? {} : { calendarId: calendar.id }),
      ...fieldsOf(patch),
      ...toEventColumns({ when, rrule, exdates }),
      ...(ownEvent ? { sequence: { increment: 1 } } : {}),
      ...membersOf(memberIds, null),
      ...(patch.hidden === undefined ? {} : { hidden: patch.hidden }),
    },
    include: eventInclude,
  });
  // Hiding takes the whole series: its overrides would otherwise still show the moved occurrences.
  if (patch.hidden !== undefined) {
    await tx.event.updateMany({
      where: seriesOverrides(master, {}),
      data: { hidden: patch.hidden },
    });
  }
  // Who an imported series is for is Lantern's to say (CAL-7), but its moved occurrences are override rows that can't
  // be assigned one by one (`assertWritable`), so the series' members reach them too, as hiding does. A local series'
  // overrides keep members of their own, given through `this`.
  if (master.source !== "local" && master.rrule !== null && memberIds !== undefined) {
    await assignOverrides(tx, master, memberIds);
  }
  if (clearExceptions) {
    await tx.event.updateMany({
      where: seriesOverrides(master, {}),
      data: { deletedAt: fromInstant(nowInstant()), sequence: { increment: 1 } },
    });
  } else if (calendar !== null) {
    // The overrides share the master's uid, and the unique index is per calendar.
    await tx.event.updateMany({
      where: seriesOverrides(master, {}),
      data: { calendarId: calendar.id },
    });
  }
  await recordAudit(tx, {
    principal,
    action: "event.update",
    entity: "event",
    entityId: master.id,
    diff: { scope: "all", fields: Object.keys(patch), clearedExceptions: clearExceptions },
  });
  await publishChange(tx, ["event"], [master.id]);
  const overrides = clearExceptions ? 0 : await countOverrides(tx, toEventRecord(row));
  return toEvent(toEventRecord(row), overrides);
}

/**
 * The one-occurrence change (`this`): the override row, created, updated, or revived from a soft-deleted one.
 *
 * @param tx - The transaction.
 * @param principal - Who is changing it.
 * @param master - The series master.
 * @param scope - The occurrence's key and its time from the rule.
 * @param patch - The fields to change; `rrule` and `calendarId` are ignored, an override has neither of its own.
 * @returns The override as stored.
 */
async function updateOccurrence(
  tx: Tx,
  principal: Principal,
  master: EventRecord,
  scope: OccurrenceScope,
  patch: EventUpdate,
): Promise<CalendarEvent> {
  const existing = await tx.event.findFirst({
    where: seriesOverrides(master, { recurrenceId: scope.key }),
    include: eventInclude,
  });
  const current = existing === null ? null : toEventRecord(existing);
  const from = current ?? master;
  const when = patch.when ?? current?.when ?? scope.base;
  // The key is the series' (a date for an all-day series, an instant for a timed one) even when this occurrence is
  // being switched to or from all-day, so it's checked against the master's kind.
  assertEventShape({ when, rrule: null, recurrenceId: scope.key, exdates: [] }, master.when.allDay);
  const memberIds =
    patch.memberIds === undefined || patch.memberIds === null
      ? patch.memberIds
      : await checkMembers(tx, patch.memberIds);
  const fields = {
    title: patch.title ?? from.title,
    description: patch.description === undefined ? from.description : patch.description,
    location: patch.location === undefined ? from.location : patch.location,
    ...toEventColumns({ when, rrule: null, exdates: [] }),
  };
  // A new override, or one brought back, starts from the master's members unless the patch names its own.
  const startingMembers = {
    membersManual: memberIds === undefined ? master.membersManual : memberIds !== null,
    ids: memberIds === undefined ? master.memberIds : (memberIds ?? []),
  };
  const stale = current === null ? await staleOverride(tx, master, scope.key) : null;
  let row;
  if (current !== null) {
    row = await tx.event.update({
      where: { id: current.id },
      data: { ...fields, sequence: { increment: 1 }, ...membersOf(memberIds, null) },
      include: eventInclude,
    });
  } else if (stale !== null) {
    // The occurrence had an override that was soft-deleted (a change to the series' time or rule clears them). The
    // unique index on calendar, uid, and recurrence id counts deleted rows too, so a second row for the key can't be
    // created; the old one comes back instead, with none of its old values: it starts from the master as a new override
    // would. Its sequence keeps rising, so a calendar app that saw the old override takes the new one as later.
    row = await tx.event.update({
      where: { id: stale.id },
      data: {
        ...fields,
        deletedAt: null,
        sequence: { increment: 1 },
        membersManual: startingMembers.membersManual,
        members: {
          deleteMany: {},
          create: startingMembers.ids.map((memberId) => ({ memberId })),
        },
      },
      include: eventInclude,
    });
  } else {
    row = await tx.event.create({
      data: {
        id: uuidv7(),
        calendarId: master.calendarId,
        uid: master.uid,
        recurrenceId: scope.key,
        ...fields,
        membersManual: startingMembers.membersManual,
        members: { create: startingMembers.ids.map((memberId) => ({ memberId })) },
      },
      include: eventInclude,
    });
  }
  // The series changed too: outbound feeds (CAL-12) and invites (M8) key on the master's sequence.
  await tx.event.update({ where: { id: master.id }, data: { sequence: { increment: 1 } } });
  await recordAudit(tx, {
    principal,
    action: "event.update",
    entity: "event",
    entityId: row.id,
    diff: { scope: "this", seriesId: master.id, instance: scope.key, fields: Object.keys(patch) },
  });
  await publishChange(tx, ["event"], [master.id, row.id]);
  return toEvent(toEventRecord(row), 0);
}

/**
 * The split (`following`): the old series ends before the occurrence, a new one starts at it.
 *
 * @param tx - The transaction.
 * @param principal - Who is changing it.
 * @param master - The series master.
 * @param scope - The occurrence's key and its time from the rule.
 * @param patch - The fields the new series takes; the rest it copies from the old one. A `when` or `rrule` equal to
 *   the occurrence's time and the series' rule is no change; the occurrence's own override, if it has one, takes the
 *   patch too.
 * @returns The new series' master as stored.
 */
async function splitSeries(
  tx: Tx,
  principal: Principal,
  master: EventRecord,
  scope: OccurrenceScope,
  patch: EventUpdate,
): Promise<CalendarEvent> {
  const { allDay } = master.when;
  const oldRule = master.rrule ?? "";
  // Exceptions keep their keys only while the time and the rule do. Values are compared, as for `all`, rather than
  // the fields' presence: a client that sends the occurrence's own time and the series' own rule back (older editors
  // send every field they show) changes neither, and the later EXDATEs and overrides move to the new series. The
  // time is compared with the occurrence's time from the rule, which is where the new series starts.
  const timeChanged = patch.when !== undefined && !sameWhen(patch.when, scope.base);
  const ruleChanged = patch.rrule !== undefined && patch.rrule !== master.rrule;
  const keepExceptions = !timeChanged && !ruleChanged;
  const when = patch.when ?? scope.base;
  // The series' own rule sent back still has its COUNT reduced by the occurrences that stay behind, and so does a
  // changed rule that carries the old COUNT over (see `changedRuleAfterSplit`).
  const rrule =
    patch.rrule === undefined || !ruleChanged
      ? ruleAfterSplit(oldRule, () => occurrencesBefore(master, scope.key))
      : patch.rrule === null
        ? null
        : changedRuleAfterSplit(oldRule, patch.rrule, () => occurrencesBefore(master, scope.key));
  const movedExdates = keepExceptions
    ? master.exdates.filter((key) => compareKeys(key, scope.key, allDay) >= 0)
    : [];
  assertEventShape({ when, rrule, recurrenceId: null, exdates: movedExdates });
  const calendar =
    patch.calendarId === undefined || patch.calendarId === master.calendarId
      ? { id: master.calendarId }
      : await resolveCalendar(tx, patch.calendarId);
  const memberIds =
    patch.memberIds === undefined || patch.memberIds === null
      ? patch.memberIds
      : await checkMembers(tx, patch.memberIds);
  const newId = uuidv7();
  const row = await tx.event.create({
    data: {
      id: newId,
      calendarId: calendar.id,
      uid: `${newId}@lantern`,
      title: patch.title ?? master.title,
      description: patch.description === undefined ? master.description : patch.description,
      location: patch.location === undefined ? master.location : patch.location,
      ...toEventColumns({ when, rrule, exdates: movedExdates }),
      ...membersOf(memberIds, master),
    },
    include: eventInclude,
  });
  await tx.event.update({
    where: { id: master.id },
    data: {
      ...toEventColumns({
        when: master.when,
        rrule: ruleEndingBefore(oldRule, scope.key, allDay),
        exdates: master.exdates.filter((key) => compareKeys(key, scope.key, allDay) < 0),
      }),
      sequence: { increment: 1 },
    },
  });
  // The occurrence the change was made from may be an override (moved, renamed, or with members of its own), which
  // moves to the new series as it is, with the later ones. The change is meant for it, though: left alone, a rename
  // would reach every occurrence after it but not the one the person edited, and a time set back to the rule's, which
  // is no change of the series' time (above), would leave it where it had been moved. So it takes the patch's fields
  // first, while it still has the old series' uid; a `when` here can only be the rule's time for its key.
  if (keepExceptions) {
    const own = await tx.event.findFirst({
      where: seriesOverrides(master, { recurrenceId: scope.key }),
      select: { id: true },
    });
    const data = {
      ...fieldsOf(patch),
      ...(patch.when === undefined
        ? {}
        : toEventColumns({ when: patch.when, rrule: null, exdates: [] })),
      ...membersOf(memberIds, null),
    };
    if (own !== null && Object.keys(data).length > 0) {
      await tx.event.update({ where: { id: own.id }, data });
    }
  }
  const later = await overridesFrom(tx, master, scope.key);
  if (later.length > 0) {
    await tx.event.updateMany({
      where: { id: { in: later } },
      data: keepExceptions
        ? { uid: row.uid, calendarId: calendar.id, sequence: { increment: 1 } }
        : { deletedAt: fromInstant(nowInstant()), sequence: { increment: 1 } },
    });
  }
  await recordAudit(tx, {
    principal,
    action: "event.split",
    entity: "event",
    entityId: master.id,
    diff: { instance: scope.key, newEventId: newId, fields: Object.keys(patch), keepExceptions },
  });
  await publishChange(tx, ["event"], [master.id, newId]);
  return toEvent(toEventRecord(row), movedExdates.length + (keepExceptions ? later.length : 0));
}

/**
 * Refuses a change to an event Lantern doesn't own (CAL-7). An imported event belongs to its feed, and a change to
 * its title or time would be undone at the next sync; but who it is for is Lantern's to say, so a change of members
 * alone, to the whole series, is allowed. It survives syncs because the import matches rows by UID and
 * RECURRENCE-ID, keeps their ids, and never writes their members.
 *
 * @param master - The series master (or single event).
 * @param patch - The change, for an update; none for a delete.
 * @param scope - Which occurrences the update is for.
 * @throws ValidationFailedError (`read_only_event`) for anything else on an imported event.
 */
function assertWritable(master: EventRecord, patch?: EventUpdate, scope?: EventScope): void {
  if (master.source === "local") {
    if (patch?.hidden !== undefined) {
      throw new ValidationFailedError(
        "Only events from a subscribed calendar can be hidden; delete this one instead.",
        "not_imported",
      );
    }
    return;
  }
  // Who an imported event is for, and whether it's hidden, are Lantern's own and survive syncs (CAL-7); everything
  // else is the feed's, and the next sync would undo a change to it.
  const lanternOnly =
    patch !== undefined &&
    Object.keys(patch).length > 0 &&
    Object.keys(patch).every((key) => key === "memberIds" || key === "hidden") &&
    (scope === undefined || scope.scope === "all");
  if (lanternOnly) return;
  throw new ValidationFailedError(
    "Events from a subscribed calendar can't be changed in Lantern, except who they are for and whether they show.",
    "read_only_event",
  );
}

/**
 * The series a row belongs to: the row itself for a master or a single event, else its live master. An override
 * without one (an invite to one occurrence, or a feed's occurrence whose series isn't in it) stands for itself, as
 * the expander shows it, so it can still be given members or hidden.
 *
 * @param tx - The transaction.
 * @param id - The row's id.
 * @returns The record.
 * @throws NotFoundError for an unknown or deleted id.
 */
async function findMaster(tx: Tx, id: string): Promise<EventRecord> {
  const row = toEventRecord(await findEvent(tx, id));
  if (row.recurrenceId === null) return row;
  const master = await tx.event.findFirst({
    where: { calendarId: row.calendarId, uid: row.uid, recurrenceId: null, deletedAt: null },
    include: eventInclude,
  });
  return master === null ? row : toEventRecord(master);
}

/**
 * What a scope means for this series.
 *
 * @param tx - The transaction.
 * @param master - The series master, or a single event.
 * @param scope - The requested scope.
 * @returns `all` for a single event, for `all`, and for `following` on the first occurrence; otherwise the
 *   occurrence's key and time.
 * @throws ValidationFailedError `invalid_instance` for a key of the wrong kind, `unknown_instance` for one the rule
 *   never yields (and no override has).
 */
async function resolveScope(
  tx: Tx,
  master: EventRecord,
  scope: EventScope,
): Promise<ResolvedScope> {
  if (scope.scope === "all" || master.rrule === null || scope.instance === undefined) {
    return { kind: "all" };
  }
  const key = canonicalOriginalStart(scope.instance, master.when.allDay);
  if (key === null) {
    throw new ValidationFailedError("The instance isn't an occurrence key.", "invalid_instance");
  }
  if (scope.scope === "following" && key === originalStartOf(master.when)) return { kind: "all" };
  const base = occurrenceAt(master, key) ?? (await overrideWhen(tx, master, key));
  if (base === null) {
    throw new ValidationFailedError("The series has no such occurrence.", "unknown_instance");
  }
  return { kind: scope.scope, key, base };
}

/**
 * An existing override's time, for a key the rule no longer yields.
 *
 * @param tx - The transaction.
 * @param master - The series master.
 * @param key - The occurrence's key.
 * @returns Its time, or `null` without an override.
 */
async function overrideWhen(tx: Tx, master: EventRecord, key: OriginalStart): Promise<When | null> {
  const row = await tx.event.findFirst({
    where: seriesOverrides(master, { recurrenceId: key }),
    include: eventInclude,
  });
  return row === null ? null : toEventRecord(row).when;
}

/**
 * A soft-deleted override for one occurrence, which still holds the occurrence's key in the unique index.
 *
 * @param tx - The transaction.
 * @param master - The series master.
 * @param key - The occurrence's key.
 * @returns Its id, or `null` when there is none.
 */
async function staleOverride(
  tx: Tx,
  master: EventRecord,
  key: OriginalStart,
): Promise<{ id: string } | null> {
  return tx.event.findFirst({
    where: { ...seriesOverrides(master, { recurrenceId: key }), deletedAt: { not: null } },
    select: { id: true },
  });
}

/**
 * Gives a series' live overrides the members just set on its master.
 *
 * @param tx - The transaction.
 * @param master - The series master.
 * @param memberIds - Checked ids to assign, or `null` for the calendar's defaults.
 *
 * Side effects: rewrites the overrides' `membersManual` and their `event_member` rows.
 */
async function assignOverrides(
  tx: Tx,
  master: EventRecord,
  memberIds: readonly string[] | null,
): Promise<void> {
  const rows = await tx.event.findMany({
    where: seriesOverrides(master, {}),
    select: { id: true },
  });
  if (rows.length === 0) return;
  const ids = rows.map((row) => row.id);
  await tx.event.updateMany({
    where: { id: { in: ids } },
    data: { membersManual: memberIds !== null },
  });
  await tx.eventMember.deleteMany({ where: { eventId: { in: ids } } });
  const assigned = memberIds ?? [];
  if (assigned.length > 0) {
    await tx.eventMember.createMany({
      data: ids.flatMap((eventId) => assigned.map((memberId) => ({ eventId, memberId }))),
    });
  }
}

/**
 * The live overrides of a series from a key on.
 *
 * @param tx - The transaction.
 * @param master - The series master.
 * @param key - The first key that counts.
 * @returns Their ids.
 */
async function overridesFrom(tx: Tx, master: EventRecord, key: OriginalStart): Promise<string[]> {
  const rows = await tx.event.findMany({
    where: seriesOverrides(master, {}),
    select: { id: true, recurrenceId: true },
  });
  return rows
    .filter((row) => compareKeys(row.recurrenceId ?? "", key, master.when.allDay) >= 0)
    .map((row) => row.id);
}

/**
 * How many live overrides a series has.
 *
 * @param db - The client or transaction.
 * @param master - The series master, or a single event (none).
 * @returns The count.
 */
async function countOverrides(db: Db | Tx, master: EventRecord): Promise<number> {
  if (master.rrule === null || master.recurrenceId !== null) return 0;
  return db.event.count({ where: seriesOverrides(master, {}) });
}

/**
 * The `where` for a series' live overrides.
 *
 * @param master - The series master.
 * @param extra - Narrows it further.
 * @param extra.recurrenceId - One occurrence's key; without it, every override.
 * @returns The filter.
 */
function seriesOverrides(
  master: EventRecord,
  extra: { recurrenceId?: string },
): Prisma.EventWhereInput {
  return {
    calendarId: master.calendarId,
    uid: master.uid,
    recurrenceId: extra.recurrenceId ?? { not: null },
    deletedAt: null,
  };
}

/**
 * The text fields of a patch, for an update.
 *
 * @param patch - The patch.
 * @returns The columns it sets.
 */
function fieldsOf(patch: EventUpdate) {
  return {
    ...(patch.title === undefined ? {} : { title: patch.title }),
    ...(patch.description === undefined ? {} : { description: patch.description }),
    ...(patch.location === undefined ? {} : { location: patch.location }),
  };
}

/**
 * The member columns for a write.
 *
 * @param memberIds - Checked ids to assign, `null` for the calendar's defaults, `undefined` for no change.
 * @param copyFrom - For a new row with no change: the record whose members it starts from.
 * @returns The columns, for a create (copying) or an update (replacing).
 */
function membersOf(memberIds: readonly string[] | null | undefined, copyFrom: EventRecord | null) {
  if (memberIds === undefined) {
    return copyFrom === null
      ? {}
      : {
          membersManual: copyFrom.membersManual,
          members: { create: copyFrom.memberIds.map((memberId) => ({ memberId })) },
        };
  }
  return {
    membersManual: memberIds !== null,
    members: {
      ...(copyFrom === null ? { deleteMany: {} } : {}),
      create: (memberIds ?? []).map((memberId) => ({ memberId })),
    },
  };
}

/**
 * Whether two times are the same.
 *
 * @param a - A time.
 * @param b - Another.
 * @returns True when kind, start, end, and zone all match.
 */
function sameWhen(a: When, b: When): boolean {
  if (a.allDay && b.allDay) return a.startDate.equals(b.startDate) && a.endDate.equals(b.endDate);
  if (!a.allDay && !b.allDay) {
    return a.start.equals(b.start) && a.end.equals(b.end) && a.tzid === b.tzid;
  }
  return false;
}

/**
 * A live event row.
 *
 * @param db - The client or transaction.
 * @param id - The row's id.
 * @returns The row with its members.
 * @throws NotFoundError when there is no such row, or it is deleted.
 */
async function findEvent(db: Db | Tx, id: string) {
  const row = await db.event.findFirst({ where: { id, deletedAt: null }, include: eventInclude });
  if (row === null) throw new NotFoundError("There is no such event.");
  return row;
}

/**
 * The calendar an event goes on.
 *
 * @param tx - The transaction.
 * @param id - The chosen calendar, or none for the default.
 * @returns A live local calendar.
 * @throws ValidationFailedError `unknown_calendar` for an id that isn't one; ConflictError `no_calendar` when the
 *   household has no visible local calendar to default to.
 */
async function resolveCalendar(tx: Tx, id: string | undefined): Promise<{ id: string }> {
  if (id === undefined) {
    const first = await tx.calendar.findFirst({
      where: { deletedAt: null, kind: "local", visible: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true },
    });
    if (first === null) {
      throw new ConflictError("There is no calendar to put the event on.", "no_calendar");
    }
    return first;
  }
  const chosen = await tx.calendar.findFirst({
    where: { id, deletedAt: null, kind: "local" },
    select: { id: true },
  });
  if (chosen === null) {
    throw new ValidationFailedError("There is no such calendar.", "unknown_calendar");
  }
  return chosen;
}

/**
 * An event record on the wire: the stored fields, without the iCalendar uid.
 *
 * @param record - The record.
 * @param exceptions - How many EXDATEs and overrides the series has (the editor warns before clearing them).
 * @returns The wire shape.
 */
function toEvent(record: EventRecord, exceptions: number): CalendarEvent {
  return {
    exceptions,
    id: record.id,
    calendarId: record.calendarId,
    recurrenceId: record.recurrenceId,
    sequence: record.sequence,
    title: record.title,
    description: record.description,
    location: record.location,
    when: record.when,
    rrule: record.rrule,
    exdates: [...record.exdates],
    membersManual: record.membersManual,
    memberIds: [...record.memberIds],
    source: record.source,
    hidden: record.hidden,
  };
}
