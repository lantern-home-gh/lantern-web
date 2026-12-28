// route.int.test.ts: /api/v1/routines and /api/v1/routines/:id: reading the household's routines, and an adult's
// adding, changing, pausing, and deleting one, with its steps.

// A routine's steps are written as the whole list, in order: steps keeping their ids keep their rows, so a day's run
// still knows them; its days are stored as the chore engine's rule; its window ends after it starts; and it belongs
// to a member who does chores.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { routineSchema, routinesResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, noticeNumber, seedCalendar, type EventSeed } from "../events/test-support";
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
  call(POST, "POST", "/api/v1/routines", { principal, body });
const patch = (id: string, body: unknown, principal = seed.adult) =>
  call(PATCH, "PATCH", `/api/v1/routines/${id}`, { principal, body, params: { id } });
const remove = (id: string, principal = seed.adult) =>
  call(DELETE, "DELETE", `/api/v1/routines/${id}`, { principal, params: { id } });
const routines = async () =>
  routinesResponseSchema.parse(
    await (await call(GET, "GET", "/api/v1/routines", { principal: seed.display })).json(),
  );

// A school morning, for the child.
const morning = () => ({
  memberId: seed.ids.child,
  name: "Morning",
  windowStart: "06:30",
  windowEnd: "08:30",
  days: [5, 1, 2, 3, 4],
  points: 3,
  steps: [
    { title: "Get dressed", emoji: "👕" },
    { title: "Eat breakfast", emoji: "🥣" },
    { title: "Brush teeth" },
  ],
});

describe("/api/v1/routines", () => {
  it("answers 401 without credentials, and shows every role but the contributor, and a display the routines", async () => {
    expect((await call(GET, "GET", "/api/v1/routines")).status).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/routines", { principal })).status).toBe(200);
    }
    // The contributor reads only what Photos needs (APP-5).
    expect(
      (await call(GET, "GET", "/api/v1/routines", { principal: seed.contributor })).status,
    ).toBe(403);
  });

  it("MEM-1: refuses a child, a display without a PIN, and the contributor", async () => {
    expect((await add(morning(), seed.child)).status).toBe(403);
    expect(await (await add(morning(), seed.display)).json()).toMatchObject({
      code: "pin_required",
    });
    expect((await add(morning(), seed.contributor)).status).toBe(403);
    expect(await routines()).toEqual([]);
  });

  it("CHR-5: adds a routine with its days in order and its steps, and announces and audits it", async () => {
    const before = seed.notices.length;
    const response = await add(morning());
    expect(response.status).toBe(201);
    const routine = routineSchema.parse(await response.json());
    expect(routine).toMatchObject({
      name: "Morning",
      days: [1, 2, 3, 4, 5],
      points: 3,
      active: true,
      steps: [
        { title: "Get dressed", emoji: "👕" },
        { title: "Eat breakfast", emoji: "🥣" },
        { title: "Brush teeth", emoji: null },
      ],
    });
    expect((await db.routine.findUniqueOrThrow({ where: { id: routine.id } })).daysRrule).toBe(
      "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
    );
    expect((await noticeNumber(seed, before + 1)).entities).toEqual(["routine"]);
    expect(
      await db.auditLog.count({ where: { action: "routine.create", entityId: routine.id } }),
    ).toBe(1);
  });

  it("CHR-5: refuses a window that ends before it starts, a member who doesn't do chores, and no steps", async () => {
    expect((await add({ ...morning(), windowEnd: "06:00" })).status).toBe(400);
    expect(
      await (await add({ ...morning(), memberId: seed.ids.contributor })).json(),
    ).toMatchObject({ status: 422, code: "unknown_member" });
    expect((await add({ ...morning(), steps: [] })).status).toBe(400);
    const created = routineSchema.parse(await (await add(morning())).json());
    expect(await (await patch(created.id, { windowStart: "09:00" })).json()).toMatchObject({
      status: 422,
      code: "invalid_window",
    });
  });

  // A day's run names the steps it has done; a step kept must keep its id, or the run would lose it.
  it("CHR-5: writes steps as the whole list, keeping the ids of those kept, and every day as daily", async () => {
    const created = routineSchema.parse(await (await add(morning())).json());
    const [dressed, , teeth] = created.steps;
    const changed = routineSchema.parse(
      await (
        await patch(created.id, {
          days: [1, 2, 3, 4, 5, 6, 7],
          steps: [
            { id: teeth?.id, title: "Brush your teeth", emoji: "🦷" },
            { title: "Feed the fish", emoji: "🐟" },
            { id: dressed?.id, title: "Get dressed", emoji: "👕" },
          ],
        })
      ).json(),
    );
    expect(changed.steps.map((step) => step.title)).toEqual([
      "Brush your teeth",
      "Feed the fish",
      "Get dressed",
    ]);
    expect(changed.steps[0]?.id).toBe(teeth?.id);
    expect(changed.steps[2]?.id).toBe(dressed?.id);
    expect(changed.days).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect((await db.routine.findUniqueOrThrow({ where: { id: created.id } })).daysRrule).toBe(
      "FREQ=DAILY",
    );
  });

  it("CHR-5: pauses a routine, and deletes it softly for whoever may delete records", async () => {
    const created = routineSchema.parse(await (await add(morning())).json());
    expect(
      routineSchema.parse(await (await patch(created.id, { active: false })).json()).active,
    ).toBe(false);
    expect((await remove(created.id, seed.child)).status).toBe(403);
    expect((await remove(created.id)).status).toBe(204);
    expect((await remove(created.id)).status).toBe(404);
    expect((await patch(created.id, { name: "Gone" })).status).toBe(404);
    expect((await routines()).some((routine) => routine.id === created.id)).toBe(false);
    expect(
      (await db.routine.findUniqueOrThrow({ where: { id: created.id } })).deletedAt,
    ).not.toBeNull();
  });
});
