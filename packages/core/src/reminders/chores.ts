// chores.ts: chore reminders: a chore with a due time, such as a medication at 8:00, reminds at that time unless it's
// done: its member's own browsers with their chore reminders on, and the adults' with everyone's chores on.

// It runs in the reminders job beside event reminders (events.ts), with the same window and the same record: due at
// its time and for 10 minutes after, each reminder a `push_reminder` row written before its push is queued. Chores
// kept off displays are reminded too; that's what the switch is for (#535).

import { Temporal, nowInstant, type PushPrefs } from "@app/shared";
import { choreDay } from "../chores/day";
import { householdDate } from "../chores/schedule";
import type { Db } from "../db";
import type { sendJob } from "../jobs/queue";
import type { Principal } from "../principal";
import { queuePush } from "../push/notify";
import type { PushMessage } from "../push/send";
import { readPushPrefs } from "../push/subscriptions";
import { LATE_MINUTES } from "./events";

/** What a chore reminder says, for its words. */
export interface ChoreReminderAbout {
  readonly title: string;
  /** The member it's for, or null for anyone's. */
  readonly name: string | null;
  /** When it's due: today at its time, on the household's clock. */
  readonly at: Temporal.Instant;
  /** Whether it's the browser's own member's chore, which needs no name. */
  readonly own: boolean;
}

/** The words of a chore reminder for one browser, from its prefs (`showDetails`) and the chore. */
export type ChoreReminderWords = (prefs: PushPrefs, about: ChoreReminderAbout) => PushMessage;

/**
 * Sends the chore reminders whose time has come, today's on the household's clock.
 *
 * Who hears: a chore in a member's column reminds that member's own browsers with chore reminders on; anyone's chore, a
 * child's, and the chore of a member without a login remind the browsers of admins and adults with everyone's chore
 * reminders on, which is how a child without a login is reminded through a parent. Another adult's chore is theirs to
 * hear. A browser hears each chore once, whichever way it qualifies.
 *
 * @param db - The database client.
 * @param words - The reminder's words, per browser.
 * @param now - The time of this run; the clock's by default.
 * @param send - Queues a job; pg-boss's by default.
 * @returns How many reminders were queued.
 * @throws Error when the job queue can't be reached; the reminders recorded before it stay sent.
 * Side effects: writes `push_reminder`; send-push jobs.
 */
export async function sendChoreReminders(
  db: Db,
  words: ChoreReminderWords,
  now: Temporal.Instant = nowInstant(),
  send?: typeof sendJob,
): Promise<number> {
  const browsers = (
    await db.pushSubscription.findMany({
      // A subscription made with a replaced key pair gets nothing (#1942).
      where: {
        keyReplacedAt: null,
        OR: [
          { prefs: { path: ["choreReminders"], equals: true } },
          { prefs: { path: ["householdChoreReminders"], equals: true } },
        ],
      },
      select: {
        id: true,
        userId: true,
        prefs: true,
        user: { select: { member: { select: { id: true, role: true, active: true } } } },
      },
    })
  ).flatMap((browser) => {
    const { member } = browser.user;
    return member === null || !member.active || member.role === "contributor"
      ? []
      : [{ id: browser.id, prefs: readPushPrefs(browser.prefs), member, userId: browser.userId }];
  });
  const first = browsers[0];
  if (first === undefined) return 0;

  const household = await db.household.findFirst({
    where: { singleton: true },
    select: { timezone: true },
  });
  const timeZone = household?.timezone ?? "UTC";
  const today = householdDate(now, timeZone);
  // Read as a member, not a display, so the chores kept off displays are in it.
  const reader: Principal = {
    kind: "user",
    userId: first.userId,
    memberId: first.member.id,
    role: first.member.role,
  };
  const day = await choreDay(db, reader, today);
  const members = new Map(
    (await db.member.findMany({ select: { id: true, name: true, role: true, userId: true } })).map(
      (row) => [row.id, row],
    ),
  );
  // Whose chores the adults hear with everyone's on: anyone's, the children's, and those of members without a login.
  const looked = (memberId: string | null) => {
    if (memberId === null) return true;
    const member = members.get(memberId);
    return member?.role === "child" || member?.userId === null;
  };
  const due = (time: string) =>
    today.toZonedDateTime({ timeZone, plainTime: Temporal.PlainTime.from(time) }).toInstant();
  const timely = (time: string) =>
    Temporal.Instant.compare(due(time), now) <= 0 &&
    Temporal.Instant.compare(due(time), now.subtract({ minutes: LATE_MINUTES })) > 0;

  // Today's timed chores not done, with whose they are (null for anyone's). Owed ones from earlier days are past.
  const pending = [
    ...day.columns.flatMap((column) =>
      column.occurrences.map((occurrence) => ({
        occurrence,
        memberId: column.memberId,
      })),
    ),
    ...day.anyone.map((occurrence) => ({ occurrence, memberId: null as string | null })),
  ].flatMap(({ occurrence, memberId }) =>
    occurrence.time === null ||
    occurrence.completion !== null ||
    occurrence.overdue ||
    !timely(occurrence.time)
      ? []
      : [{ occurrence, memberId, time: occurrence.time }],
  );

  let queued = 0;
  for (const browser of browsers) {
    const adult = browser.member.role === "admin" || browser.member.role === "adult";
    for (const { occurrence, memberId, time } of pending) {
      const own = memberId === browser.member.id;
      const hears =
        (own && browser.prefs.choreReminders) ||
        (adult && browser.prefs.householdChoreReminders && looked(memberId));
      if (!hears) continue;
      const refKey = `${occurrence.choreId}/${occurrence.key}/${memberId ?? "anyone"}`;
      const { count } = await db.pushReminder.createMany({
        data: [{ subscriptionId: browser.id, kind: "chore", refKey }],
        skipDuplicates: true,
      });
      if (count === 0) continue;
      const about: ChoreReminderAbout = {
        title: occurrence.title,
        name: memberId === null ? null : (members.get(memberId)?.name ?? null),
        at: due(time),
        own,
      };
      await queuePush(browser.id, words(browser.prefs, about), send);
      queued += 1;
    }
  }
  return queued;
}
