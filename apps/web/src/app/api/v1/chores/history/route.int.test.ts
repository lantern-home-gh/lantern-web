// route.int.test.ts: GET /api/v1/chores/history: a member's chores over days, due and done, missed, anyone's they did,
// and the points earned, worked out by the engine.

// A child's daily chore over the last three days and today, done on two of them: one missed day, and today not yet
// missed; an anyone's chore the child did; and the span checked.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { appendPoints, completeOccurrence, createChore, getDb } from "@app/core";
import { choreHistorySchema, newChoreSchema, nowInstant, type NewChoreBody } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

let seed: EventSeed;
const db = getDb();
let timeZone = "UTC";
const ids: Record<string, string> = {};

/**
 * A day offset from the household's today, as text.
 *
 * @param offset - Days from today.
 * @returns The date.
 */
const dayAt = (offset: number) =>
  nowInstant().toZonedDateTimeISO(timeZone).toPlainDate().add({ days: offset }).toString();

const history = (start: string, end: string, principal = seed.adult) =>
  call(GET, "GET", `/api/v1/chores/history?start=${start}&end=${end}`, { principal });

beforeAll(async () => {
  seed = await seedCalendar();
  timeZone = (await db.household.findFirstOrThrow()).timezone;
  const chore = async (body: NewChoreBody) =>
    (await createChore(db, seed.adult, newChoreSchema.parse(body))).id;
  ids.bed = await chore({
    title: "Make your bed",
    rrule: "FREQ=DAILY",
    startsOn: dayAt(-3),
    assigneeIds: [seed.ids.child],
    points: 2,
  });
  ids.cats = await chore({
    title: "Feed the cats",
    rrule: "FREQ=DAILY",
    startsOn: dayAt(-3),
    points: 1,
  });
  await completeOccurrence(db, seed.child, ids.bed, dayAt(-3));
  await completeOccurrence(db, seed.child, ids.bed, dayAt(-1));
  await completeOccurrence(db, seed.display, ids.cats, dayAt(-2), seed.ids.child);
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("GET /api/v1/chores/history", () => {
  it("answers 401 without credentials", async () => {
    expect(
      (await call(GET, "GET", `/api/v1/chores/history?start=${dayAt(-3)}&end=${dayAt(0)}`)).status,
    ).toBe(401);
  });

  it("CHR-6: counts a member's chores due and done by day, the missed, anyone's they did, and the points", async () => {
    const response = await history(dayAt(-3), dayAt(3));
    expect(response.status).toBe(200);
    const child = choreHistorySchema
      .parse(await response.json())
      .members.find((member) => member.memberId === seed.ids.child);
    // Four days of the bed up to today; the days after today count nothing.
    expect(child).toMatchObject({ due: 4, done: 2, anyone: 1, points: 5 });
    expect(child?.days.map((day) => [day.due, day.done])).toEqual([
      [1, 1],
      [1, 0],
      [1, 1],
      [1, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
    // Two days ago is missed; today isn't yet.
    expect(child?.missed.map((entry) => entry.date.toString())).toEqual([dayAt(-2)]);
    expect(child?.missed[0]).toMatchObject({ choreId: ids.bed, title: "Make your bed" });
  });

  // Every reversal was taken off, a habit log's and a to-do star's too, while their credits were left out (#1371).
  it("RWD-1: leaves habit logs' and to-do stars' credits and reversals out of the points", async () => {
    await db.$transaction(async (tx) => {
      for (const [reason, delta, refType] of [
        ["habit", 3, "habit_log"],
        ["reversal", -3, "habit_log"],
        ["todo", 1, "todo"],
        ["reversal", -1, "todo"],
      ] as const) {
        await appendPoints(tx, seed.adult, {
          memberId: seed.ids.child,
          delta,
          reason,
          refType,
          refId: `history-${refType}`,
        });
      }
    });
    const child = choreHistorySchema
      .parse(await (await history(dayAt(-3), dayAt(3))).json())
      .members.find((member) => member.memberId === seed.ids.child);
    expect(child?.points).toBe(5);
  });

  it("refuses a span that ends before it starts or runs past 31 days", async () => {
    expect(await (await history(dayAt(0), dayAt(-1))).json()).toMatchObject({
      status: 422,
      code: "invalid_range",
    });
    expect((await history(dayAt(-31), dayAt(0))).status).toBe(422);
    expect((await history(dayAt(-30), dayAt(0))).status).toBe(200);
  });
});
