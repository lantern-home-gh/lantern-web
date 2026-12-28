// invites.ts: invites from the household's inbox into its Invited calendar: an iTIP REQUEST creates or updates its
// events, and a CANCEL removes them or one of their occurrences, each matched by UID.

// SEQUENCE decides what's newer (RFC 5546, 2.1.4): an organizer raises it with each change that matters, and mail
// can arrive late, twice, or out of order, so a request applies only over an older one, and a cancellation only over
// what it was sent for. Invited events are read only in Lantern, as a subscribed calendar's are, so their stored
// sequence stays the organizer's.

import { nowInstant, type InboxAction } from "@app/shared";
import { originalStartOf } from "../calendar/keys";
import type { OriginalStart } from "../calendar/types";
import { publishChange } from "../changes/notify";
import type { Tx } from "../db";
import { eventInclude, toEventColumns, toEventRecord } from "../db/calendar";
import { fromInstant } from "../db/dates";
import { parseCancellations, parseFeed, type ParsedEvent } from "../feeds/parse";

/** The Invited calendar's name and colour when the first invite makes it; an admin can change both. */
const INVITED = { name: "Invited", color: "sky" } as const;

/**
 * The iTIP method an iCalendar object names (RFC 5546), such as REQUEST or CANCEL.
 *
 * @param calendar - The object's text.
 * @returns The method, uppercase, or an empty string without one.
 */
export function methodOf(calendar: string): string {
  return (/^METHOD:(.*)$/im.exec(calendar)?.[1] ?? "").trim().toUpperCase();
}

/**
 * The household's Invited calendar, made with the first invite (EML-3).
 *
 * Side effects: creates the `calendar` row and publishes a `calendar` notice when there is none.
 *
 * @param tx - The transaction.
 * @returns Its id.
 */
async function invitedCalendar(tx: Tx): Promise<string> {
  const existing = await tx.calendar.findFirst({
    where: { kind: "invited", deletedAt: null },
    select: { id: true },
  });
  if (existing !== null) return existing.id;
  const created = await tx.calendar.create({
    data: { kind: "invited", ...INVITED },
    select: { id: true },
  });
  await publishChange(tx, ["calendar"], [created.id]);
  return created.id;
}

/** A stored row as a request compares with it. */
interface StoredRow {
  readonly id: string;
  readonly sequence: number;
  readonly deletedAt: Date | null;
}

/**
 * Where a request's event is stored: the row it lands on, if any, and the key it's kept under.
 *
 * An override whose series isn't in the message (Outlook and Exchange send a changed occurrence alone) is keyed in
 * the form of the series Lantern holds, a plain date for an all-day series and an instant otherwise, as a
 * cancellation is, so it replaces that one occurrence and never the series. Without a stored series it keeps the
 * form its RECURRENCE-ID gives, standing alone until the series arrives. A single event stored for that occurrence
 * before overrides kept their key (#1363) is taken over, rather than shown beside it.
 *
 * Mail comes out of order, so an override never brings back what was cancelled after it was sent: a series
 * cancelled at its SEQUENCE or later, or an occurrence its stored series skips (organizers don't restore one).
 *
 * @param tx - The transaction.
 * @param calendarId - The Invited calendar.
 * @param event - The event from the message.
 * @returns The row (`null` for a new one), the key, and whether to leave the event as it is (`late`).
 */
async function storedFor(
  tx: Tx,
  calendarId: string,
  event: ParsedEvent,
): Promise<{ row: StoredRow | null; recurrenceId: OriginalStart | null; late: boolean }> {
  const find = (recurrenceId: OriginalStart | null) =>
    tx.event.findFirst({
      where: { calendarId, uid: event.uid, recurrenceId },
      select: { id: true, sequence: true, deletedAt: true },
    });
  if (event.recurrenceId === null) {
    return { row: await find(null), recurrenceId: null, late: false };
  }
  const master = await tx.event.findFirst({
    where: { calendarId, uid: event.uid, recurrenceId: null },
    include: eventInclude,
  });
  let key = event.recurrenceId;
  let skipped = false;
  if (master !== null && event.lone !== null) {
    const series = toEventRecord(master);
    key = series.when.allDay ? event.lone.date : event.lone.instant;
    if (series.rrule === null && originalStartOf(series.when) === key) {
      return { row: master, recurrenceId: key, late: false };
    }
    skipped = series.exdates.includes(key);
  }
  const row = await find(key);
  const cancelled =
    master !== null && master.deletedAt !== null && event.sequence <= master.sequence;
  return { row, recurrenceId: key, late: skipped || (row === null && cancelled) };
}

/**
 * Applies a REQUEST (or PUBLISH): each event, and each override of a series, is created, or updated when its
 * SEQUENCE is higher than the stored one, which also brings back one cancelled before. An override sent without its
 * series changes only its own occurrence ({@link storedFor}).
 *
 * @param tx - The transaction.
 * @param calendar - The iCalendar object.
 * @param zone - The household's zone, for floating times and an unknown TZID's recurrence.
 * @returns An action per event.
 */
async function applyRequest(tx: Tx, calendar: string, zone: string): Promise<InboxAction[]> {
  const { events } = parseFeed(calendar, zone);
  if (events.length === 0) return [{ kind: "calendar", method: methodOf(calendar) }];
  const calendarId = await invitedCalendar(tx);
  const actions: InboxAction[] = [];
  const changed: string[] = [];
  for (const event of events) {
    const columns = {
      title: event.title,
      description: event.description,
      location: event.location,
      sequence: event.sequence,
      ...toEventColumns({ when: event.when, rrule: event.rrule, exdates: event.exdates }),
    };
    const { row, recurrenceId, late } = await storedFor(tx, calendarId, event);
    const action = { kind: "invite", uid: event.uid, title: event.title } as const;
    if (late) {
      actions.push({ ...action, outcome: "unchanged" });
    } else if (row === null) {
      const created = await tx.event.create({
        data: { calendarId, uid: event.uid, recurrenceId, source: "email", ...columns },
        select: { id: true },
      });
      changed.push(created.id);
      actions.push({ ...action, outcome: "created" });
    } else if (event.sequence > row.sequence) {
      await tx.event.update({
        where: { id: row.id },
        data: { ...columns, recurrenceId, deletedAt: null },
      });
      changed.push(row.id);
      actions.push({ ...action, outcome: row.deletedAt === null ? "updated" : "created" });
    } else {
      actions.push({ ...action, outcome: "unchanged" });
    }
  }
  if (changed.length > 0) await publishChange(tx, ["event"], changed);
  return actions;
}

/**
 * Applies a CANCEL:
 * - for a whole event, sent for its SEQUENCE or a later one, its rows go, softly, keeping that SEQUENCE so an older
 *   request arriving late can't bring it back;
 * - for one occurrence, it becomes an EXDATE on its series, and an override of it goes. Without a series (an invite
 *   to that occurrence alone), its override goes, or a single event stored for it before overrides kept their key.
 *
 * @param tx - The transaction.
 * @param calendar - The iCalendar object.
 * @param zone - The household's zone.
 * @returns An action per event named.
 */
async function applyCancel(tx: Tx, calendar: string, zone: string): Promise<InboxAction[]> {
  const cancels = parseCancellations(calendar, zone);
  const invited = await tx.calendar.findFirst({
    where: { kind: "invited", deletedAt: null },
    select: { id: true },
  });
  const now = fromInstant(nowInstant());
  const actions: InboxAction[] = [];
  const changed: string[] = [];
  for (const cancel of cancels) {
    const rows =
      invited === null
        ? []
        : await tx.event.findMany({
            where: { calendarId: invited.id, uid: cancel.uid, deletedAt: null },
            include: eventInclude,
          });
    const master = rows.find((row) => row.recurrenceId === null);
    const action = {
      kind: "invite",
      uid: cancel.uid,
      title: (master ?? rows[0])?.title ?? "",
    } as const;
    if (rows.length === 0) {
      actions.push({ ...action, outcome: "unknown" });
      continue;
    }
    if (cancel.occurrence === null) {
      if (master !== undefined && cancel.sequence < master.sequence) {
        actions.push({ ...action, outcome: "unchanged" });
        continue;
      }
      const ids = rows.map((row) => row.id);
      await tx.event.updateMany({
        where: { id: { in: ids } },
        data: { deletedAt: now, sequence: cancel.sequence },
      });
      changed.push(...ids);
      actions.push({ ...action, outcome: "cancelled" });
      continue;
    }
    // One occurrence: the key in the series' own form, a date for an all-day series and an instant otherwise. With
    // no series stored, an override stands alone in the form its own RECURRENCE-ID gave, which a CANCEL doesn't say.
    const { date, instant } = cancel.occurrence;
    const key = master?.allDay === true ? date : instant;
    const keys = master === undefined ? [date, instant] : [key];
    const gone = rows
      .filter((row) => row.recurrenceId !== null && keys.includes(row.recurrenceId))
      .map((row) => row.id);
    const series = master === undefined ? null : toEventRecord(master);
    const recurring = series !== null && series.rrule !== null;
    if (series !== null && !recurring) {
      // A single event, whose EXDATEs nothing reads: it goes itself when it is the occurrence cancelled.
      if (originalStartOf(series.when) === key) gone.push(series.id);
    } else if (series !== null && !series.exdates.includes(key)) {
      await tx.event.update({
        where: { id: series.id },
        data: toEventColumns({ ...series, exdates: [...series.exdates, key] }),
      });
      changed.push(series.id);
    }
    if (gone.length > 0) {
      await tx.event.updateMany({ where: { id: { in: gone } }, data: { deletedAt: now } });
      changed.push(...gone);
    }
    // An occurrence nothing stored stands for is one Lantern doesn't have; a series' EXDATE always counts.
    const cancelled = recurring || gone.length > 0;
    actions.push({ ...action, outcome: cancelled ? "cancelled" : "unknown" });
  }
  if (changed.length > 0) await publishChange(tx, ["event"], changed);
  return actions;
}

/**
 * Applies an invite from the inbox to the Invited calendar (EML-3), by its iTIP method: REQUEST and PUBLISH create or
 * update events, CANCEL removes them, and anything else (REPLY, COUNTER, ...) is only logged.
 *
 * Side effects: `event` rows (source `email`) and `event` notices; the Invited calendar and a `calendar` notice with
 * the first invite.
 *
 * @param tx - The transaction the message is logged in.
 * @param calendar - The message's calendar part.
 * @returns What was done, for the log.
 * @throws FeedError (`not_calendar`) when the part isn't an iCalendar object, which logs the message as failed.
 */
export async function applyInvite(tx: Tx, calendar: string): Promise<InboxAction[]> {
  const method = methodOf(calendar);
  const household = await tx.household.findFirst({ select: { timezone: true } });
  const zone = household?.timezone ?? "UTC";
  if (method === "REQUEST" || method === "PUBLISH") return applyRequest(tx, calendar, zone);
  if (method === "CANCEL") return applyCancel(tx, calendar, zone);
  return [{ kind: "calendar", method }];
}
