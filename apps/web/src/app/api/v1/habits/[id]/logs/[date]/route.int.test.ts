// route.int.test.ts: PUT /api/v1/habits/:id/logs/:date: a day's count as a state, its points matched under the member's
// lock (up, down, replayed, and across points switched off and on), the days it takes, and who may log.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { habitSchema, nowInstant } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../../../events/test-support";
import { PUT } from "./route";

vi.mock("@/server/principal", () => import("../../../../events/test-support"));

let seed: EventSeed;
const db = getDb();
let habitId = "";

/**
 * The household's today: the seed's household is on London's clock.
 *
 * @returns The day.
 */
const today = () => nowInstant().toZonedDateTimeISO("Europe/London").toPlainDate();

beforeAll(async () => {
  seed = await seedCalendar();
  const habit = await db.habit.create({
    data: {
      memberId: seed.ids.child,
      title: "Read",
      targetCount: 2,
      period: "day",
      pointsPerLog: 3,
    },
  });
  habitId = habit.id;
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

const log = (
  count: number,
  date = today().toString(),
  principal: Principal = seed.display,
  id = habitId,
) =>
  call(PUT, "PUT", `/api/v1/habits/${id}/logs/${date}`, {
    principal,
    body: { count },
    params: { id, date },
  });

/**
 * What the child has earned from this habit's logs.
 *
 * @returns The sum of the habit's entries.
 */
async function earned(): Promise<number> {
  const sum = await db.pointEntry.aggregate({
    where: { memberId: seed.ids.child, refType: "habit_log" },
    _sum: { delta: true },
  });
  return sum._sum.delta ?? 0;
}

describe("PUT /api/v1/habits/:id/logs/:date", () => {
  it("RWD-6, RWD-1: sets the day's count, earning its points, and answers with the progress", async () => {
    const response = await log(2);
    expect(response.status).toBe(200);
    expect(habitSchema.parse(await response.json())).toMatchObject({
      todayCount: 2,
      progress: { count: 2, target: 2, met: true },
      streak: { current: 1, longest: 1 },
    });
    expect(await earned()).toBe(6);
  });

  // A log is a state: the same count again (a retry, a replayed queue) changes nothing.
  it("RWD-1: credits nothing more for the same count again, and gives back what a lower count didn't earn", async () => {
    await log(2);
    expect(await earned()).toBe(6);
    await log(1);
    expect(await earned()).toBe(3);
    const reversal = await db.pointEntry.findFirst({
      where: { refType: "habit_log", reason: "reversal" },
      orderBy: { createdAt: "desc" },
    });
    expect(reversal?.delta).toBe(-3);
    await log(0);
    expect(await earned()).toBe(0);
    expect(await db.habitLog.count({ where: { habitId } })).toBe(1);
  });

  // As for chores: what's done while points are off earns nothing later, and taking it off gives nothing back.
  it("RWD-8: credits nothing while points are off, and only logs added once they're back earn", async () => {
    const household = await db.household.findFirstOrThrow();
    const settings = household.settings as object;
    await db.household.update({
      where: { id: household.id },
      data: { settings: { ...settings, points: false } },
    });
    await log(2);
    expect(await earned()).toBe(0);
    await db.household.update({
      where: { id: household.id },
      data: { settings: { ...settings, points: true } },
    });
    await log(1);
    expect(await earned()).toBe(0);
    await log(3);
    expect(await earned()).toBe(6);
  });

  // The whole count was priced again at the rate now, so a replay after an adult changed it appended a correction,
  // and the habit passing to someone else left the earlier member's points while paying the new one (#1371).
  it("RWD-1: prices only the logs added or taken off, and moves the day's points with the habit's member", async () => {
    await db.habit.update({ where: { id: habitId }, data: { pointsPerLog: 5 } });
    const entries = await db.pointEntry.count({ where: { refType: "habit_log" } });
    await log(3);
    expect(await db.pointEntry.count({ where: { refType: "habit_log" } })).toBe(entries);
    expect(await earned()).toBe(6);
    await log(4);
    expect(await earned()).toBe(11);

    await db.habit.update({ where: { id: habitId }, data: { memberId: seed.ids.adult } });
    await log(5);
    expect(await earned()).toBe(0);
    const adults = await db.pointEntry.aggregate({
      where: { memberId: seed.ids.adult, refType: "habit_log" },
      _sum: { delta: true },
    });
    expect(adults._sum.delta).toBe(16);

    await log(0);
    await db.habit.update({
      where: { id: habitId },
      data: { memberId: seed.ids.child, pointsPerLog: 3 },
    });
    expect(
      (await db.pointEntry.aggregate({ where: { refType: "habit_log" }, _sum: { delta: true } }))
        ._sum.delta,
    ).toBe(0);
  });

  it("takes a day up to 30 days back, never a future one or one that isn't a day", async () => {
    expect((await log(1, today().subtract({ days: 30 }).toString())).status).toBe(200);
    const old = await log(1, today().subtract({ days: 31 }).toString());
    expect(old.status).toBe(422);
    expect(await old.json()).toMatchObject({ code: "too_old" });
    const future = await log(1, today().add({ days: 1 }).toString());
    expect(future.status).toBe(422);
    expect(await future.json()).toMatchObject({ code: "future_date" });
    expect((await log(1, "2031-02-30")).status).toBe(404);
    expect((await log(101)).status).toBe(400);
  });

  it("refuses a paused habit and a deleted one", async () => {
    const paused = await db.habit.create({
      data: {
        memberId: seed.ids.child,
        title: "Paused",
        targetCount: 1,
        period: "day",
        active: false,
      },
    });
    const refused = await log(1, today().toString(), seed.display, paused.id);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "paused" });
    await db.habit.update({ where: { id: paused.id }, data: { deletedAt: new Date() } });
    expect((await log(1, today().toString(), seed.display, paused.id)).status).toBe(404);
  });

  it("MEM-1: the habit's member, adults, and displays log; another child and the contributor can't", async () => {
    expect((await log(1, today().toString(), seed.child)).status).toBe(200);
    expect((await log(1, today().toString(), seed.adult)).status).toBe(200);
    const adults = await db.habit.create({
      data: { memberId: seed.ids.adult, title: "Run", targetCount: 1, period: "day" },
    });
    expect((await log(1, today().toString(), seed.child, adults.id)).status).toBe(403);
    expect((await log(1, today().toString(), seed.contributor)).status).toBe(403);
    expect(
      (
        await call(PUT, "PUT", `/api/v1/habits/${habitId}/logs/${today().toString()}`, {
          body: { count: 1 },
          params: { id: habitId, date: today().toString() },
        })
      ).status,
    ).toBe(401);
  });
});
