// route.int.test.ts: /api/v1/habits and /api/v1/habits/:id: reading the household's habits with where each stands, and
// an adult's adding, changing, pausing, and deleting one.

// A habit belongs to a member who does chores; its target is at least one and its points never negative, which the
// database enforces too; its progress and streak are worked out from its logs for the household's today.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import {
  HABIT_LOG_DAYS_BACK,
  habitSchema,
  habitsResponseSchema,
  nowInstant,
  recentSince,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { DELETE, PATCH } from "./[id]/route";
import { GET, POST } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
const db = getDb();

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

const add = (body: unknown, principal = seed.adult) =>
  call(POST, "POST", "/api/v1/habits", { principal, body });
const patch = (id: string, body: unknown, principal = seed.adult) =>
  call(PATCH, "PATCH", `/api/v1/habits/${id}`, { principal, body, params: { id } });
const remove = (id: string, principal = seed.adult) =>
  call(DELETE, "DELETE", `/api/v1/habits/${id}`, { principal, params: { id } });
const habits = async () =>
  habitsResponseSchema.parse(
    await (await call(GET, "GET", "/api/v1/habits", { principal: seed.display })).json(),
  );

/**
 * The household's today: the seed's household is on London's clock.
 *
 * @returns The day.
 */
const today = () => nowInstant().toZonedDateTimeISO("Europe/London").toPlainDate();

describe("/api/v1/habits", () => {
  it("RWD-6: adds a habit for a member, audited and announced, with nothing logged yet", async () => {
    const response = await add({
      memberId: seed.ids.child,
      title: " Read 20 minutes ",
      emoji: "📚",
      target: 5,
      period: "week",
      points: 1,
    });
    expect(response.status).toBe(201);
    const habit = habitSchema.parse(await response.json());
    expect(habit).toMatchObject({
      memberId: seed.ids.child,
      title: "Read 20 minutes",
      target: 5,
      period: "week",
      points: 1,
      active: true,
      todayCount: 0,
      progress: { count: 0, target: 5, met: false },
      streak: { current: 0, longest: 0 },
    });
    await vi.waitFor(
      () => {
        expect(seed.notices).toContainEqual({ entities: ["habit"], ids: [habit.id] });
      },
      { timeout: 5_000 },
    );
    expect(await db.auditLog.count({ where: { action: "habit.create", entityId: habit.id } })).toBe(
      1,
    );
  });

  it("RWD-6: reads its progress and streak from its logs, for the household's today", async () => {
    const habit = habitSchema.parse(
      await (
        await add({ memberId: seed.ids.child, title: "Practise", target: 1, period: "day" })
      ).json(),
    );
    const day = (back: number) =>
      new Date(`${today().subtract({ days: back }).toString()}T00:00:00Z`);
    await db.habitLog.createMany({
      data: [0, 1, 2].map((back) => ({
        habitId: habit.id,
        date: day(back),
        count: back === 0 ? 2 : 1,
      })),
    });
    const read = (await habits()).find((entry) => entry.id === habit.id);
    expect(read).toMatchObject({
      todayCount: 2,
      progress: { count: 2, target: 1, met: true },
      streak: { current: 3, longest: 3 },
    });
  });

  // Guards #1052: the Chores screen shows and logs a forgotten day from these alone, that week's progress included.
  it("RWD-6: carries its recent logs, from the start of the week holding the oldest day that can be logged", async () => {
    const habit = habitSchema.parse(
      await (
        await add({ memberId: seed.ids.child, title: "Walk", target: 3, period: "week" })
      ).json(),
    );
    const { weekStart } = await db.household.findFirstOrThrow({ select: { weekStart: true } });
    const since = recentSince(today(), { period: "week", target: 3, weekStart });
    const kept = [
      ...new Set([since, today().subtract({ days: HABIT_LOG_DAYS_BACK }), today()].map(String)),
    ];
    await db.habitLog.createMany({
      data: [since.subtract({ days: 1 }).toString(), ...kept].map((date) => ({
        habitId: habit.id,
        date: new Date(`${date}T00:00:00Z`),
        count: 1,
      })),
    });
    const read = (await habits()).find((entry) => entry.id === habit.id);
    expect(read?.recent.map((log) => log.date.toString())).toEqual(kept);
  });

  it("changes, pauses, and deletes a habit; a deleted one is gone from the list", async () => {
    const habit = habitSchema.parse(
      await (
        await add({ memberId: seed.ids.child, title: "Stretch", target: 3, period: "week" })
      ).json(),
    );
    const changed = habitSchema.parse(
      await (await patch(habit.id, { target: 4, active: false })).json(),
    );
    expect(changed).toMatchObject({ target: 4, active: false });
    expect((await habits()).find((entry) => entry.id === habit.id)?.active).toBe(false);
    expect((await remove(habit.id)).status).toBe(204);
    expect((await habits()).map((entry) => entry.id)).not.toContain(habit.id);
    expect((await remove(habit.id)).status).toBe(404);
    expect((await patch(habit.id, { target: 2 })).status).toBe(404);
  });

  it("refuses a member who doesn't do chores, a target of nothing, and negative points", async () => {
    const contributor = await add({
      memberId: seed.ids.contributor,
      title: "x",
      target: 1,
      period: "day",
    });
    expect(contributor.status).toBe(422);
    expect(await contributor.json()).toMatchObject({ code: "unknown_member" });
    expect(
      (await add({ memberId: seed.ids.child, title: "x", target: 0, period: "day" })).status,
    ).toBe(400);
    expect(
      (await add({ memberId: seed.ids.child, title: "x", target: 1, period: "day", points: -1 }))
        .status,
    ).toBe(400);
    const habit = habitSchema.parse(
      await (
        await add({ memberId: seed.ids.child, title: "Checks", target: 1, period: "day" })
      ).json(),
    );
    await expect(
      db.habit.update({ where: { id: habit.id }, data: { targetCount: 0 } }),
    ).rejects.toThrow();
  });

  it("MEM-1: reads for every member but the contributor and every display; writes for adults", async () => {
    expect((await call(GET, "GET", "/api/v1/habits")).status).toBe(401);
    expect((await call(GET, "GET", "/api/v1/habits", { principal: seed.child })).status).toBe(200);
    expect((await call(GET, "GET", "/api/v1/habits", { principal: seed.contributor })).status).toBe(
      403,
    );
    const body = { memberId: seed.ids.child, title: "Mine", target: 1, period: "day" };
    for (const principal of [seed.child, seed.display, seed.contributor]) {
      expect((await add(body, principal)).status).toBe(403);
    }
    const habit = habitSchema.parse(await (await add(body)).json());
    for (const principal of [seed.child, seed.display]) {
      expect((await patch(habit.id, { target: 2 }, principal)).status).toBe(403);
      expect((await remove(habit.id, principal)).status).toBe(403);
    }
  });
});
