// chores.int.test.ts: chore reminders against a real database: who is reminded of which chores at their due times,
// never twice, and not once done.

// The queue is replaced, so the test reads what would be sent without the worker.

import {
  DEFAULT_PUSH_PREFS,
  Temporal,
  newChoreSchema,
  type NewChoreBody,
  type PushPrefs,
} from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createChore } from "../chores/chores";
import { getDb } from "../db";
import type { Principal } from "../principal";
import type { SendPushJob } from "../push/notify";
import { sendChoreReminders, type ChoreReminderAbout } from "./chores";

const db = getDb();
// A fixed moment, a Wednesday at 10:00 in London.
const NOW = Temporal.Instant.from("2031-03-12T10:00:00Z");
const at = (time: string) => Temporal.Instant.from(`2031-03-12T${time}:00Z`);
const KEYS = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
};

let jo: Principal;
let maya = "";
let leo = "";
let joTablet = "";
let mayaPhone = "";
const queued: SendPushJob[] = [];
const send = (_queue: string, data: object) => {
  queued.push(data as SendPushJob);
  return Promise.resolve("job");
};
// The body names whose chore it is, or "own", so a test can tell how each browser heard it.
const words = (_prefs: PushPrefs, about: ChoreReminderAbout) => ({
  payload: {
    title: "Chore due",
    body: `${about.title} (${about.own ? "own" : (about.name ?? "anyone")})`,
    path: "/app/chores",
  },
  ttlSeconds: 3600,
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
 * A daily chore from the start of the month, added by Jo.
 *
 * @param body - Its title and anything else.
 * @returns Its id.
 */
async function chore(body: Omit<NewChoreBody, "rrule" | "startsOn">): Promise<string> {
  return (
    await createChore(
      db,
      jo,
      newChoreSchema.parse({ rrule: "FREQ=DAILY", startsOn: "2031-03-01", ...body }),
    )
  ).id;
}

/**
 * What each browser was sent.
 *
 * @returns Each browser's bodies, sorted.
 */
function sent(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const job of queued) (out[job.subscriptionId] ??= []).push(job.message.payload.body);
  for (const bodies of Object.values(out)) bodies.sort();
  return out;
}

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  await db.user.createMany({
    data: ["user-jo", "user-maya", "user-sam", "user-alex"].map((id) => ({
      id,
      name: id,
      email: `${id}@example.com`,
    })),
  });
  const joId = (
    await db.member.create({
      data: { name: "Jo", color: "coral", role: "admin", userId: "user-jo" },
    })
  ).id;
  jo = { kind: "user", userId: "user-jo", memberId: joId, role: "admin" };
  maya = (
    await db.member.create({
      data: { name: "Maya", color: "lime", role: "child", userId: "user-maya" },
    })
  ).id;
  // Leo has no login: his chores reach the family through the adults.
  leo = (await db.member.create({ data: { name: "Leo", color: "sky", role: "child" } })).id;
  await db.member.create({
    data: { name: "Sam", color: "mint", role: "adult", userId: "user-sam", active: false },
  });
  const alex = (
    await db.member.create({
      data: { name: "Alex", color: "lavender", role: "adult", userId: "user-alex" },
    })
  ).id;
  joTablet = await browser("user-jo", "jo", { householdChoreReminders: true });
  mayaPhone = await browser("user-maya", "maya", { choreReminders: true });
  // Neither is reminded: Jo's phone has chore reminders off, and Sam is no longer in the family.
  await browser("user-jo", "jo-phone", { eventReminders: true });
  await browser("user-sam", "sam", { choreReminders: true, householdChoreReminders: true });

  await chore({
    title: "Vitamins",
    dueTimes: ["10:00"],
    assigneeIds: [maya],
    showOnDisplay: false,
  });
  await chore({ title: "Feed the cats", dueTimes: ["10:00", "18:00"] });
  await chore({ title: "Teeth", dueTimes: ["09:55"], assigneeIds: [leo] });
  await chore({ title: "Make your bed", assigneeIds: [maya] });
  await chore({ title: "Lunchbox", dueTimes: ["12:00"], assigneeIds: [maya] });
  // Another adult's: Alex's to hear, not Jo's.
  await chore({ title: "Pills", dueTimes: ["10:00"], assigneeIds: [alex] });
});

beforeEach(() => {
  queued.length = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("sendChoreReminders", () => {
  it("APP-4: reminds a member of their own chores, and the adults of everyone's, at their due times", async () => {
    expect(await sendChoreReminders(db, words, NOW, send)).toBe(4);
    // Maya hears her own vitamins, kept off displays; Jo hears hers, anyone's cats, and Leo's teeth, five minutes ago.
    // Nobody hears the bed, which has no time, or the lunchbox, not yet due; Alex, with no browser, hears his pills.
    expect(sent()).toEqual({
      [mayaPhone]: ["Vitamins (own)"],
      [joTablet]: ["Feed the cats (anyone)", "Teeth (Leo)", "Vitamins (Maya)"],
    });
  });

  // The record goes in first, so a second run, or one overlapping it, sends nothing again.
  it("never sends one twice, and sends it up to 10 minutes late, not later", async () => {
    expect(await sendChoreReminders(db, words, NOW.add({ minutes: 5 }), send)).toBe(0);
    // The cats' evening time, reached 11 minutes late: skipped rather than sent late.
    expect(await sendChoreReminders(db, words, at("18:11"), send)).toBe(0);
  });

  it("leaves out a chore already done", async () => {
    await db.choreCompletion.create({
      data: {
        choreId: (await db.chore.findFirstOrThrow({ where: { title: "Lunchbox" } })).id,
        occurrenceDate: new Date("2031-03-12"),
        occurrenceTime: "12:00",
        memberId: maya,
        status: "done",
        completedAt: new Date("2031-03-12T11:50:00Z"),
      },
    });
    expect(await sendChoreReminders(db, words, at("12:00"), send)).toBe(0);
  });
});
