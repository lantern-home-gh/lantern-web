// events.ts: event reminders: each browser with event reminders on is told before each timed event of its
// member's, and each event for everyone, its lead time before; each reminder is recorded so none goes twice.

// The reminders job runs every minute. A reminder is due once its time (the start less the browser's lead) has come,
// and for 10 minutes after, so a worker that was down a few minutes still sends it; one later than that is skipped
// rather than sent late. The record is written before the push is queued, inside its own unique key, so two runs that
// overlap send it once.

import { Temporal, nowInstant, type PushPrefs } from "@app/shared";
import type { Db } from "../db";
import { listOccurrences } from "../calendar/events";
import type { sendJob } from "../jobs/queue";
import type { Principal } from "../principal";
import { queuePush } from "../push/notify";
import { readPushPrefs } from "../push/subscriptions";
import type { PushMessage } from "../push/send";

/** How long after its time a reminder is still sent. */
export const LATE_MINUTES = 10;

/** The furthest ahead a lead reaches: the longest a browser can choose (EVENT_REMINDER_LEADS), and a minute. */
const AHEAD_MINUTES = 121;

/**
 * Where events come from that are reminded of: every stored source, a linked household's shared calendars included,
 * but not the virtual birthdays, holidays, meals, or to-dos.
 */
const REMINDED = new Set(["local", "feed", "email", "ai", "linked"]);

/** What an event reminder says, for its words. */
export interface EventReminderAbout {
  readonly title: string;
  readonly start: Temporal.Instant;
}

/** The words of an event reminder for one browser, from its prefs (`showDetails`) and the event. */
export type EventReminderWords = (prefs: PushPrefs, about: EventReminderAbout) => PushMessage;

/**
 * Sends the event reminders whose time has come.
 *
 * @param db - The database client.
 * @param words - The reminder's words, per browser.
 * @param now - The time of this run; the clock's by default.
 * @param send - Queues a job; pg-boss's by default.
 * @returns How many reminders were queued.
 * @throws Error when the job queue can't be reached; the reminders recorded before it stay sent.
 * Side effects: writes `push_reminder`; send-push jobs.
 */
export async function sendEventReminders(
  db: Db,
  words: EventReminderWords,
  now: Temporal.Instant = nowInstant(),
  send?: typeof sendJob,
): Promise<number> {
  const browsers = (
    await db.pushSubscription.findMany({
      // A subscription made with a replaced key pair gets nothing (#1942).
      where: { prefs: { path: ["eventReminders"], equals: true }, keyReplacedAt: null },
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

  // One read of the occurrences near now serves every browser: what a member may read doesn't differ, so the first
  // browser's member reads them.
  const reader: Principal = {
    kind: "user",
    userId: first.userId,
    memberId: first.member.id,
    role: first.member.role,
  };
  const occurrences = (
    await listOccurrences(db, reader, {
      start: now.subtract({ minutes: LATE_MINUTES }),
      end: now.add({ minutes: AHEAD_MINUTES }),
    })
  ).flatMap((occurrence) =>
    occurrence.when.allDay || !REMINDED.has(occurrence.source)
      ? []
      : [{ occurrence, start: occurrence.when.start }],
  );

  let queued = 0;
  for (const browser of browsers) {
    const lead = browser.prefs.eventLeadMinutes;
    for (const { occurrence, start } of occurrences) {
      const theirs =
        occurrence.memberIds.length === 0 || occurrence.memberIds.includes(browser.member.id);
      const due = start.subtract({ minutes: lead });
      const timely =
        Temporal.Instant.compare(due, now) <= 0 &&
        Temporal.Instant.compare(due, now.subtract({ minutes: LATE_MINUTES })) > 0;
      if (!theirs || !timely) continue;
      // The event and its start: a moved event's new time is a new reminder.
      const refKey = `${occurrence.eventId}/${start.toString()}`;
      const { count } = await db.pushReminder.createMany({
        data: [{ subscriptionId: browser.id, kind: "event", refKey }],
        skipDuplicates: true,
      });
      if (count === 0) continue;
      await queuePush(browser.id, words(browser.prefs, { title: occurrence.title, start }), send);
      queued += 1;
    }
  }
  return queued;
}
