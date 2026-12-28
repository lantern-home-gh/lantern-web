// route.int.test.ts: GET /api/v1/chores/occurrences: a day's chores by member and anyone's, with what was done and by
// whom, and on today the times still owed from earlier days.

// Columns are the members who do chores, in the household's order; a rotating chore is in its turn's column, one
// without rotation in each assignee's, one without assignees in anyone's; on today a chore that rolls over adds its
// unsettled earlier times, overdue and first; a display leaves out what doesn't show on displays; balances come along.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { appendPoints, completeOccurrence, createChore, deactivateMember, getDb } from "@app/core";
import { choreDaySchema, newChoreSchema, nowInstant, type NewChoreBody } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

let seed: EventSeed;
const db = getDb();
let today: string;
const ids: Record<string, string> = {};

/**
 * A day offset from today, as text.
 *
 * @param offset - Days from today.
 * @returns The date.
 */
const dayAt = (offset: number) =>
  nowInstant().toZonedDateTimeISO(timeZone).toPlainDate().add({ days: offset }).toString();
let timeZone = "UTC";

/**
 * Adds a chore as an adult.
 *
 * @param body - The chore.
 * @returns Its id.
 */
async function chore(body: NewChoreBody): Promise<string> {
  return (await createChore(db, seed.adult, newChoreSchema.parse(body))).id;
}

/**
 * A day as a principal reads it.
 *
 * @param principal - Who reads.
 * @param date - The day; today without one.
 * @returns The day.
 */
async function read(principal = seed.admin, date?: string) {
  const path = `/api/v1/chores/occurrences${date === undefined ? "" : `?date=${date}`}`;
  return choreDaySchema.parse(await (await call(GET, "GET", path, { principal })).json());
}

beforeAll(async () => {
  seed = await seedCalendar();
  timeZone = (await db.household.findFirstOrThrow()).timezone;
  today = dayAt(0);
  ids.cats = await chore({
    title: "Feed the cats",
    rrule: "FREQ=DAILY",
    startsOn: dayAt(-7),
    dueTimes: ["07:30", "18:00"],
  });
  ids.bed = await chore({
    title: "Make your bed",
    rrule: "FREQ=DAILY",
    startsOn: dayAt(-7),
    assigneeIds: [seed.ids.child, seed.ids.adult],
  });
  // Daily, in turns from three days ago: the child, the adult, the child, then today the adult.
  ids.bins = await chore({
    title: "Bins out",
    rrule: "FREQ=DAILY",
    startsOn: dayAt(-3),
    rotation: "round_robin",
    assigneeIds: [seed.ids.child, seed.ids.adult],
    missedPolicy: "rollover",
    points: 5,
  });
  ids.vitamins = await chore({
    title: "Vitamins",
    rrule: "FREQ=DAILY",
    startsOn: dayAt(-7),
    dueTimes: ["08:00"],
    assigneeIds: [seed.ids.admin],
    showOnDisplay: false,
  });
  const done = (choreId: string, date: string, time: string | null, memberId: string) =>
    db.choreCompletion.create({
      data: {
        choreId,
        occurrenceDate: new Date(date),
        occurrenceTime: time,
        memberId,
        status: "done",
        completedAt: new Date(),
      },
    });
  await done(ids.cats, today, "07:30", seed.ids.adult);
  // The adult's turn two days ago was done, so it isn't owed.
  await done(ids.bins, dayAt(-2), null, seed.ids.adult);
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

const titles = (occurrences: readonly { title: string; overdue: boolean; date: unknown }[]) =>
  occurrences.map(
    (occurrence) =>
      `${occurrence.title}${occurrence.overdue ? ` (owed ${String(occurrence.date)})` : ""}`,
  );

describe("/api/v1/chores/occurrences", () => {
  it("answers 401 without credentials and 400 for a day that isn't one", async () => {
    expect((await call(GET, "GET", "/api/v1/chores/occurrences")).status).toBe(401);
    expect(
      (await call(GET, "GET", "/api/v1/chores/occurrences?date=soon", { principal: seed.admin }))
        .status,
    ).toBe(400);
  });

  it("CHR-3: lays today out by member, in the household's order, without the contributor", async () => {
    const day = await read();
    expect(day.date.toString()).toBe(today);
    expect(day.columns.map((column) => column.memberId)).toEqual([
      seed.ids.admin,
      seed.ids.adult,
      seed.ids.child,
    ]);
    const column = (memberId: string) =>
      titles(day.columns.find((entry) => entry.memberId === memberId)?.occurrences ?? []);
    expect(column(seed.ids.admin)).toEqual(["Vitamins"]);
    expect(column(seed.ids.adult)).toEqual(["Bins out", "Make your bed"]);
    // The child's missed turns roll over, owed and first; the adult's settled one is gone.
    expect(column(seed.ids.child)).toEqual([
      `Bins out (owed ${dayAt(-3)})`,
      `Bins out (owed ${dayAt(-1)})`,
      "Make your bed",
    ]);
  });

  // Feeding the cats twice a day, anyone's: the morning's done, by whom and when (#535).
  it("CHR-3: lists anyone's chores once per due time, with who did each", async () => {
    const { anyone } = await read();
    expect(anyone.map((occurrence) => occurrence.key)).toEqual([
      `${today}T07:30`,
      `${today}T18:00`,
    ]);
    expect(anyone[0]?.completion).toMatchObject({ memberId: seed.ids.adult, status: "done" });
    expect(anyone[1]?.completion).toBeNull();
  });

  it("CHR-2: shows a past day as it fell, with no owed times", async () => {
    const day = await read(seed.admin, dayAt(-1));
    expect(
      titles(day.columns.find((column) => column.memberId === seed.ids.child)?.occurrences ?? []),
    ).toEqual(["Bins out", "Make your bed"]);
  });

  it("leaves a display without what doesn't show on displays", async () => {
    const day = await read(seed.display);
    expect(day.columns.find((column) => column.memberId === seed.ids.admin)?.occurrences).toEqual(
      [],
    );
  });

  it("RWD-2: brings each column's balance along", async () => {
    await db.$transaction((tx) =>
      appendPoints(tx, seed.admin, { memberId: seed.ids.child, delta: 7, reason: "bonus" }),
    );
    const { balances } = await read();
    expect(balances).toEqual({ [seed.ids.admin]: 0, [seed.ids.adult]: 0, [seed.ids.child]: 7 });
  });

  it("CHR-1: refuses the contributor as an assignee", async () => {
    await expect(
      chore({
        title: "Knit",
        rrule: "FREQ=DAILY",
        startsOn: today,
        assigneeIds: [seed.ids.contributor],
      }),
    ).rejects.toMatchObject({ code: "unknown_member" });
  });

  // A day before the turns restarted showed in the first assignee's column, not done, whoever had done it (#1348).
  it("CHR-1: shows a day before a restart with whoever did it, and nobody's when nobody did", async () => {
    const towels = await chore({
      title: "Fold the towels",
      rrule: "FREQ=DAILY",
      startsOn: dayAt(-5),
      assigneeIds: [seed.ids.child, seed.ids.adult],
      rotation: "round_robin",
    });
    await completeOccurrence(db, seed.adult, towels, dayAt(-2));
    await db.chore.update({
      where: { id: towels },
      data: { rotationStartedOn: new Date(`${dayAt(0)}T00:00:00Z`) },
    });
    const holder = async (offset: number) =>
      (await read(seed.admin, dayAt(offset))).columns.find((column) =>
        column.occurrences.some((occurrence) => occurrence.choreId === towels),
      )?.memberId ?? null;
    expect(await holder(-2)).toBe(seed.ids.adult);
    expect(await holder(-3)).toBeNull();
    expect(await holder(0)).toBe(seed.ids.child);
  });

  // The turns rotated over every assignee while the columns hold active members only, so a deactivated member's turns
  // went into no column, one day in every few vanishing unseen (#1348).
  it("CHR-1: keeps every day of a rotation with someone once an assignee is deactivated", async () => {
    const ivy = await db.member.create({ data: { name: "Ivy", color: "sky", role: "child" } });
    const dishes = await chore({
      title: "Empty the dishwasher",
      rrule: "FREQ=DAILY",
      startsOn: dayAt(-7),
      assigneeIds: [seed.ids.child, ivy.id],
      rotation: "round_robin",
    });
    await deactivateMember(db, seed.admin, ivy.id);
    const holders: string[] = [];
    for (let offset = 0; offset < 6; offset += 1) {
      const day = await read(seed.admin, dayAt(offset));
      const holder = day.columns.find((column) =>
        column.occurrences.some((occurrence) => occurrence.choreId === dishes),
      );
      holders.push(holder?.memberId ?? "nobody");
    }
    expect(holders).toEqual(Array.from({ length: 6 }, () => seed.ids.child));
  });
});
