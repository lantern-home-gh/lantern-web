// route.int.test.ts: a routine's steps marked on a day (/routines/:id/runs/:date/steps/:stepId): who may, the states
// that make a replay change nothing, the points the last step brings and an undo takes back, and the day read.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { choreDay, createRoutine, getDb, type Principal } from "@app/core";
import { newRoutineSchema, nowInstant, routineRunSchema, type Routine } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../../../../../events/test-support";
import { POST } from "./route";

vi.mock("@/server/principal", () => import("../../../../../../events/test-support"));

let seed: EventSeed;
const db = getDb();
let timeZone = "UTC";
let routine: Routine;

/**
 * A day offset from the household's today.
 *
 * @param offset - Days from today.
 * @returns The date.
 */
const dayAt = (offset: number) =>
  nowInstant().toZonedDateTimeISO(timeZone).toPlainDate().add({ days: offset });

const mark = (stepId: string, done: boolean, principal: Principal = seed.child, offset = 0) => {
  const date = dayAt(offset).toString();
  return call(POST, "POST", `/api/v1/routines/${routine.id}/runs/${date}/steps/${stepId}`, {
    principal,
    params: { id: routine.id, date, stepId },
    body: { done },
  });
};
const balance = async (memberId: string) =>
  (await db.pointEntry.aggregate({ where: { memberId }, _sum: { delta: true } }))._sum.delta ?? 0;
const step = (index: number) => routine.steps[index]?.id ?? "";

beforeAll(async () => {
  seed = await seedCalendar();
  timeZone = (await db.household.findFirstOrThrow()).timezone;
  routine = await createRoutine(
    db,
    seed.adult,
    newRoutineSchema.parse({
      memberId: seed.ids.child,
      name: "Morning",
      windowStart: "06:30",
      windowEnd: "08:30",
      points: 3,
      steps: [{ title: "Get dressed" }, { title: "Brush teeth" }],
    }),
  );
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("/api/v1/routines/:id/runs/:date/steps/:stepId", () => {
  it("answers 401 without credentials", async () => {
    const date = dayAt(0).toString();
    expect(
      (
        await call(POST, "POST", `/api/v1/routines/${routine.id}/runs/${date}/steps/${step(0)}`, {
          params: { id: routine.id, date, stepId: step(0) },
          body: { done: true },
        })
      ).status,
    ).toBe(401);
  });

  it("CHR-5, RWD-1: marks steps as states, completes the run with its points once, and an undo takes them back", async () => {
    const before = await balance(seed.ids.child);
    const first = routineRunSchema.parse(await (await mark(step(0), true)).json());
    expect(first.completedStepIds).toEqual([step(0)]);
    expect(first.completedAt).toBeNull();
    // A replay of the same state changes nothing.
    expect(
      routineRunSchema.parse(await (await mark(step(0), true)).json()).completedStepIds,
    ).toEqual([step(0)]);

    const done = routineRunSchema.parse(await (await mark(step(1), true)).json());
    expect(done.completedStepIds).toEqual([step(0), step(1)]);
    expect(done.completedAt).not.toBeNull();
    expect(await balance(seed.ids.child)).toBe(before + 3);
    await mark(step(1), true);
    expect(await balance(seed.ids.child)).toBe(before + 3);

    // The day read shows the routine in the child's column, complete.
    const day = await choreDay(db, seed.adult, dayAt(0));
    const column = day.columns.find((entry) => entry.memberId === seed.ids.child);
    expect(column?.routines).toEqual([
      expect.objectContaining({
        routineId: routine.id,
        completedStepIds: [step(0), step(1)],
        points: 3,
      }),
    ]);

    // A step undone takes the completion and its points back.
    const undone = routineRunSchema.parse(await (await mark(step(0), false)).json());
    expect(undone.completedAt).toBeNull();
    expect(await balance(seed.ids.child)).toBe(before);
  });

  it("MEM-1: a child marks only their own routine; a display marks anyone's; the contributor none", async () => {
    const other = await createRoutine(
      db,
      seed.adult,
      newRoutineSchema.parse({
        memberId: seed.ids.adult,
        name: "Evening",
        windowStart: "19:00",
        windowEnd: "21:00",
        steps: [{ title: "Read" }],
      }),
    );
    const date = dayAt(0).toString();
    const markOther = (principal: Principal) =>
      call(
        POST,
        "POST",
        `/api/v1/routines/${other.id}/runs/${date}/steps/${other.steps[0]?.id ?? ""}`,
        {
          principal,
          params: { id: other.id, date, stepId: other.steps[0]?.id ?? "" },
          body: { done: true },
        },
      );
    expect((await markOther(seed.child)).status).toBe(403);
    expect((await markOther(seed.contributor)).status).toBe(403);
    expect((await markOther(seed.display)).status).toBe(200);
  });

  it("refuses a day after today, a step not its own, and an unknown day", async () => {
    expect(await (await mark(step(0), true, seed.child, 1)).json()).toMatchObject({
      status: 422,
      code: "not_yet",
    });
    expect((await mark("0190f3a0-0000-7000-8000-0000000000ff", true)).status).toBe(404);
    const date = "2031-02-30";
    expect(
      (
        await call(POST, "POST", `/api/v1/routines/${routine.id}/runs/${date}/steps/${step(0)}`, {
          principal: seed.child,
          params: { id: routine.id, date, stepId: step(0) },
          body: { done: true },
        })
      ).status,
    ).toBe(404);
  });

  // Undoing summed only the routine's member now, so after it passed to someone else nothing came back from the member
  // before, and finishing again paid the new one too (#1371).
  it("RWD-1: moves a finished run's points with the routine's member, never paying twice", async () => {
    const shared = await createRoutine(
      db,
      seed.adult,
      newRoutineSchema.parse({
        memberId: seed.ids.child,
        name: "Evening",
        windowStart: "18:00",
        windowEnd: "20:00",
        points: 4,
        steps: [{ title: "Bath" }, { title: "Story" }],
      }),
    );
    const date = dayAt(0).toString();
    const tick = (index: number, done: boolean) => {
      const stepId = shared.steps[index]?.id ?? "";
      return call(POST, "POST", `/api/v1/routines/${shared.id}/runs/${date}/steps/${stepId}`, {
        principal: seed.display,
        params: { id: shared.id, date, stepId },
        body: { done },
      });
    };
    const held = async (memberId: string) =>
      (
        await db.pointEntry.aggregate({
          where: { memberId, refType: "routine_run", refId: `${shared.id}/${date}` },
          _sum: { delta: true },
        })
      )._sum.delta ?? 0;

    await tick(0, true);
    await tick(1, true);
    expect(await held(seed.ids.child)).toBe(4);
    await db.routine.update({ where: { id: shared.id }, data: { memberId: seed.ids.adult } });
    await tick(1, false);
    expect([await held(seed.ids.child), await held(seed.ids.adult)]).toEqual([0, 0]);
    await tick(1, true);
    expect([await held(seed.ids.child), await held(seed.ids.adult)]).toEqual([0, 4]);
  });
});
