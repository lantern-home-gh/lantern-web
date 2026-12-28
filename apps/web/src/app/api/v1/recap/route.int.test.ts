// route.int.test.ts: GET /api/v1/recap: a week's recap for each member: stars earned and spent from the ledger on the
// household's clock, routines finished, and habits' streaks, with the week cut by the household's week start.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { nowInstant, recapSchema, startOfWeek } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
const db = getDb();

/**
 * The household's today: the seed's household is on London's clock.
 *
 * @returns The day.
 */
const today = () => nowInstant().toZonedDateTimeISO("Europe/London").toPlainDate();

/**
 * A date column's value for a day.
 *
 * @param text - The day, `YYYY-MM-DD`.
 * @returns The Date Prisma stores it as.
 */
const dateOf = (text: string) => new Date(`${text}T00:00:00Z`);

beforeAll(async () => {
  seed = await seedCalendar();
  // Points this week: two chores' worth, a bonus, a penalty, and a reward bought.
  await db.pointEntry.createMany({
    data: [
      { memberId: seed.ids.child, delta: 4, reason: "chore", createdBy: "system" },
      { memberId: seed.ids.child, delta: 5, reason: "bonus", createdBy: "system" },
      { memberId: seed.ids.child, delta: -1, reason: "penalty", createdBy: "system" },
      { memberId: seed.ids.child, delta: -6, reason: "redemption", createdBy: "system" },
    ],
  });
  // A routine finished today.
  const routine = await db.routine.create({
    data: {
      memberId: seed.ids.child,
      name: "Morning",
      windowStart: "07:00",
      windowEnd: "08:00",
      daysRrule: "FREQ=DAILY",
      steps: { create: [{ title: "Teeth", sortOrder: 0 }] },
    },
  });
  await db.routineRun.create({
    data: { routineId: routine.id, date: dateOf(today().toString()), completedAt: new Date() },
  });
  // A daily habit logged today and yesterday.
  const habit = await db.habit.create({
    data: { memberId: seed.ids.child, title: "Read", emoji: "📚", targetCount: 1, period: "day" },
  });
  await db.habitLog.createMany({
    data: [0, 1].map((back) => ({
      habitId: habit.id,
      date: dateOf(today().subtract({ days: back }).toString()),
      count: 1,
    })),
  });
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

const recap = async (query = "", principal = seed.display) => {
  const response = await call(GET, "GET", `/api/v1/recap${query}`, { principal });
  expect(response.status).toBe(200);
  return recapSchema.parse(await response.json());
};

describe("GET /api/v1/recap", () => {
  it("RWD-7: recaps this week for each member: stars earned and spent, routines finished, and habits' streaks", async () => {
    const week = await recap();
    // The seed's household starts its weeks on Sunday.
    expect(week.start).toEqual(startOfWeek(today(), 0));
    expect(week.end).toEqual(week.start.add({ days: 6 }));
    const kit = week.members.find((member) => member.memberId === seed.ids.child);
    expect(kit).toMatchObject({
      earned: 8,
      spent: 6,
      choresDue: 0,
      choresDone: 0,
      routinesFinished: 1,
      habits: [{ title: "Read", emoji: "📚", period: "day", streak: { current: 2, longest: 2 } }],
    });
    // A member with nothing this week has a recap of nothing, and the contributor has none.
    expect(week.members.find((member) => member.memberId === seed.ids.adult)).toMatchObject({
      earned: 0,
      spent: 0,
      routinesFinished: 0,
      habits: [],
    });
    expect(week.members.map((member) => member.memberId)).not.toContain(seed.ids.contributor);
  });

  it("RWD-7: recaps another week by any day in it, leaving this week's stars out", async () => {
    const before = await recap(`?week=${today().subtract({ weeks: 2 }).toString()}`);
    expect(before.start).toEqual(startOfWeek(today().subtract({ weeks: 2 }), 0));
    const kit = before.members.find((member) => member.memberId === seed.ids.child);
    expect(kit).toMatchObject({ earned: 0, spent: 0, routinesFinished: 0 });
    // Two weeks back, the habit hadn't started its streak.
    expect(kit?.habits[0]?.streak.current).toBe(0);
  });

  it("is for every member but the contributor, and refuses a day that isn't one", async () => {
    expect((await call(GET, "GET", "/api/v1/recap")).status).toBe(401);
    expect((await call(GET, "GET", "/api/v1/recap", { principal: seed.contributor })).status).toBe(
      403,
    );
    expect(
      (await call(GET, "GET", "/api/v1/recap?week=2031-02-30", { principal: seed.child })).status,
    ).toBe(400);
  });
});
