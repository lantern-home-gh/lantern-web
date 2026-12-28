// events.int.test.ts: event reminders against a real database: who is reminded of which events, at each browser's lead
// time, never twice, and at a moved event's new time.

// Nothing goes for a hidden calendar, an all-day event, or a browser without reminders on; a linked household's shared
// calendar is reminded of like any other. The queue is replaced, so the test reads what would be sent without the
// worker.

import { DEFAULT_PUSH_PREFS, Temporal, type PushPrefs } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { purgeDeleted } from "../purge/purge";
import type { SendPushJob } from "../push/notify";
import { sendEventReminders } from "./events";

const db = getDb();
// A fixed moment, a Wednesday at 10:00 in London.
const NOW = Temporal.Instant.from("2031-03-12T10:00:00Z");
const KEYS = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
};

let calendarId = "";
let jo = "";
let sam = "";
let joPhone = "";
let samPhone = "";
let samOff = "";
const queued: SendPushJob[] = [];
const send = (_queue: string, data: object) => {
  queued.push(data as SendPushJob);
  return Promise.resolve("job");
};
const words = (prefs: PushPrefs, about: { title: string; start: Temporal.Instant }) => ({
  payload: {
    title: "Coming up",
    body: prefs.showDetails ? about.title : "An event",
    path: "/app/calendar",
  },
  ttlSeconds: 600,
  urgency: "high" as const,
});

/**
 * A browser of a login's.
 *
 * @param userId - The login.
 * @param name - The endpoint's last part.
 * @param prefs - Its prefs.
 * @returns Its id.
 */
async function browser(userId: string, name: string, prefs: Partial<PushPrefs>): Promise<string> {
  const row = await db.pushSubscription.create({
    data: {
      userId,
      endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
      keys: KEYS,
      prefs: { ...DEFAULT_PUSH_PREFS, ...prefs },
    },
  });
  return row.id;
}

/**
 * A timed event.
 *
 * @param title - Its title.
 * @param start - When it starts.
 * @param memberIds - Whose it is; none for everyone.
 * @param rrule - Its recurrence, if any.
 * @returns Its id.
 */
async function event(
  title: string,
  start: Temporal.Instant,
  memberIds: string[] = [],
  rrule: string | null = null,
): Promise<string> {
  const end = start.add({ minutes: 30 });
  const row = await db.event.create({
    data: {
      calendarId,
      uid: `${title}@test`,
      title,
      allDay: false,
      startAt: new Date(start.epochMilliseconds),
      endAt: new Date(end.epochMilliseconds),
      tzid: "Europe/London",
      rrule,
      spanStart: new Date(start.epochMilliseconds),
      spanEnd: rrule === null ? new Date(end.epochMilliseconds) : null,
      membersManual: memberIds.length > 0,
      members: { create: memberIds.map((memberId) => ({ memberId })) },
    },
  });
  return row.id;
}

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  await db.user.createMany({
    data: ["user-jo", "user-sam"].map((id) => ({ id, name: id, email: `${id}@example.com` })),
  });
  jo = (
    await db.member.create({
      data: { name: "Jo", color: "coral", role: "admin", userId: "user-jo" },
    })
  ).id;
  sam = (
    await db.member.create({
      data: { name: "Sam", color: "mint", role: "adult", userId: "user-sam" },
    })
  ).id;
  calendarId = (await db.calendar.create({ data: { name: "Family", color: "slate" } })).id;
  joPhone = await browser("user-jo", "jo", {
    eventReminders: true,
    eventLeadMinutes: 15,
    showDetails: true,
  });
  samPhone = await browser("user-sam", "sam", { eventReminders: true, eventLeadMinutes: 30 });
  samOff = await browser("user-sam", "sam-tablet", { choreReminders: true });
});

beforeEach(() => {
  queued.length = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("sendEventReminders", () => {
  it("CAL-11: reminds each browser at its own lead, of its member's events and everyone's", async () => {
    // Jo's swim at 10:15, 15 minutes on: Jo's phone, whose lead is 15. Sam's isn't, with a lead of 30.
    await event("Swim", NOW.add({ minutes: 15 }), [jo]);
    // Everyone's dinner at 10:30: Sam's phone, lead 30; Jo's comes at 10:15.
    await event("Dinner", NOW.add({ minutes: 30 }));
    expect(await sendEventReminders(db, words, NOW, send)).toBe(2);
    expect(new Map(queued.map((job) => [job.subscriptionId, job.message.payload.body]))).toEqual(
      new Map([
        [joPhone, "Swim"],
        [samPhone, "An event"],
      ]),
    );
    expect(queued.map((job) => job.subscriptionId)).not.toContain(samOff);
  });

  // The record goes in first, so a second run, or one overlapping it, sends nothing again.
  it("never sends one twice, and sends it up to 10 minutes late, not later", async () => {
    expect(await sendEventReminders(db, words, NOW, send)).toBe(0);
    expect(await sendEventReminders(db, words, NOW.add({ minutes: 5 }), send)).toBe(0);
    // 12:00 for a 12:15 event, reached only 11 minutes late: skipped rather than sent late.
    await event("Late", Temporal.Instant.from("2031-03-12T12:15:00Z"), [jo]);
    expect(
      await sendEventReminders(db, words, Temporal.Instant.from("2031-03-12T12:11:00Z"), send),
    ).toBe(0);
    expect(
      await sendEventReminders(db, words, Temporal.Instant.from("2031-03-12T12:05:00Z"), send),
    ).toBe(1);
  });

  it("CAL-11: reminds of a recurring event's next occurrence, and of a moved event at its new time", async () => {
    // Daily at 13:15 from Monday: Wednesday's is reminded at 13:00.
    await event("Practice", Temporal.Instant.from("2031-03-10T13:15:00Z"), [jo], "FREQ=DAILY");
    expect(
      await sendEventReminders(db, words, Temporal.Instant.from("2031-03-12T13:00:00Z"), send),
    ).toBe(1);
    const moved = await event("Dentist", Temporal.Instant.from("2031-03-12T15:15:00Z"), [jo]);
    expect(
      await sendEventReminders(db, words, Temporal.Instant.from("2031-03-12T15:00:00Z"), send),
    ).toBe(1);
    const later = Temporal.Instant.from("2031-03-12T16:15:00Z");
    await db.event.update({
      where: { id: moved },
      data: {
        startAt: new Date(later.epochMilliseconds),
        endAt: new Date(later.add({ minutes: 30 }).epochMilliseconds),
        spanStart: new Date(later.epochMilliseconds),
        spanEnd: new Date(later.add({ minutes: 30 }).epochMilliseconds),
      },
    });
    expect(
      await sendEventReminders(db, words, Temporal.Instant.from("2031-03-12T16:00:00Z"), send),
    ).toBe(1);
  });

  it("leaves out a hidden calendar's events, all-day ones, and a browser without reminders on", async () => {
    const hidden = await db.calendar.create({
      data: { name: "Hidden", color: "slate", visible: false },
    });
    const at = Temporal.Instant.from("2031-03-12T18:15:00Z");
    await db.event.create({
      data: {
        calendarId: hidden.id,
        uid: "hidden@test",
        title: "Hidden",
        allDay: false,
        startAt: new Date(at.epochMilliseconds),
        endAt: new Date(at.add({ minutes: 30 }).epochMilliseconds),
        tzid: "Europe/London",
        spanStart: new Date(at.epochMilliseconds),
        spanEnd: new Date(at.add({ minutes: 30 }).epochMilliseconds),
      },
    });
    expect(
      await sendEventReminders(db, words, Temporal.Instant.from("2031-03-12T18:00:00Z"), send),
    ).toBe(0);
    // Sam's all-day event that evening's day: no time to be reminded at.
    await db.event.create({
      data: {
        calendarId,
        uid: "allday@test",
        title: "Holiday",
        allDay: true,
        startDate: new Date("2031-03-12T00:00:00Z"),
        endDate: new Date("2031-03-13T00:00:00Z"),
        spanStart: new Date("2031-03-11T00:00:00Z"),
        spanEnd: new Date("2031-03-14T00:00:00Z"),
        membersManual: true,
        members: { create: [{ memberId: sam }] },
      },
    });
    expect(
      await sendEventReminders(db, words, Temporal.Instant.from("2031-03-12T18:00:00Z"), send),
    ).toBe(0);
  });

  // #1377: `linked` was left out of the sources reminded of, as though it were virtual.
  it("CAL-11: reminds of events from a linked household's shared calendar", async () => {
    const linked = await db.calendar.create({
      data: { kind: "linked", name: "Garcia's Family", color: "slate" },
    });
    const at = Temporal.Instant.from("2031-03-12T20:15:00Z");
    await db.event.create({
      data: {
        calendarId: linked.id,
        source: "linked",
        uid: "garcia-dinner@test",
        title: "Dinner at the Garcias'",
        allDay: false,
        startAt: new Date(at.epochMilliseconds),
        endAt: new Date(at.add({ minutes: 30 }).epochMilliseconds),
        tzid: "Europe/London",
        spanStart: new Date(at.epochMilliseconds),
        spanEnd: new Date(at.add({ minutes: 30 }).epochMilliseconds),
      },
    });
    // Everyone's, at 20:15: Jo's phone, lead 15, at 20:00.
    expect(
      await sendEventReminders(db, words, Temporal.Instant.from("2031-03-12T20:00:00Z"), send),
    ).toBe(1);
    expect(queued.map((job) => job.message.payload.body)).toEqual(["Dinner at the Garcias'"]);
  });

  it("APP-4: forgets what it sent once a month has passed", async () => {
    const before = await db.pushReminder.count();
    expect(before).toBeGreaterThan(0);
    const { pushReminders } = await purgeDeleted(db, { now: NOW.add({ hours: 24 * 31 }) });
    expect(pushReminders).toBe(before);
  });
});
