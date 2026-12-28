// route.int.test.ts: skipping a chore's occurrence (/skip, #2033): who may, whose name it's kept in, that it earns
// nothing, and that a skipped time is settled for the day, the rollover, and history.

// A skip is a `skipped` completion: an adult's or admin's alone, a replay changing nothing, a done time refused, and
// undo taking it away as it does a completion.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { choreDay, choreHistory, createChore, getDb, type Principal } from "@app/core";
import {
  Temporal,
  choreCompletionResultSchema,
  newChoreSchema,
  nowInstant,
  type NewChoreBody,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../../../../events/test-support";
import { POST as complete } from "../complete/route";
import { POST as undo } from "../undo/route";
import { POST as skip } from "./route";

vi.mock("@/server/principal", () => import("../../../../../events/test-support"));

let seed: EventSeed;
const db = getDb();
let timeZone = "UTC";
const ids: Record<string, string> = {};

/**
 * A day offset from the household's today.
 *
 * @param offset - Days from today.
 * @returns The date.
 */
const dateAt = (offset: number) =>
  nowInstant().toZonedDateTimeISO(timeZone).toPlainDate().add({ days: offset });
const dayAt = (offset: number) => dateAt(offset).toString();

/**
 * Adds a chore as an adult.
 *
 * @param body - The chore.
 * @returns Its id.
 */
async function chore(body: NewChoreBody): Promise<string> {
  return (await createChore(db, seed.adult, newChoreSchema.parse(body))).id;
}

const write = (
  route: typeof skip,
  verb: string,
  choreId: string,
  occurrence: string,
  principal: Principal,
  memberId?: string,
) =>
  call(route, "POST", `/api/v1/chores/${choreId}/occurrences/${occurrence}/${verb}`, {
    principal,
    params: { id: choreId, occurrence },
    body: memberId === undefined ? {} : { memberId },
  });
const skipped = (choreId: string, occurrence: string, principal: Principal, memberId?: string) =>
  write(skip, "skip", choreId, occurrence, principal, memberId);
const balance = async (memberId: string) =>
  (await db.pointEntry.aggregate({ where: { memberId }, _sum: { delta: true } }))._sum.delta ?? 0;

beforeAll(async () => {
  seed = await seedCalendar();
  timeZone = (await db.household.findFirstOrThrow()).timezone;
  ids.cats = await chore({
    title: "Feed the cats",
    rrule: "FREQ=DAILY",
    startsOn: dayAt(-3),
    dueTimes: ["07:30", "18:00"],
    points: 1,
  });
  ids.plants = await chore({
    title: "Water the plants",
    rrule: "FREQ=DAILY",
    startsOn: dayAt(-2),
    assigneeIds: [seed.ids.child],
    points: 3,
    missedPolicy: "rollover",
  });
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("/api/v1/chores/:id/occurrences/:occurrence/skip", () => {
  // A child can't excuse their own chores, and a display needs an adult's PIN.
  it("CHR-3: refuses a child and a display without a PIN", async () => {
    const plants = ids.plants ?? "";
    expect(await (await skipped(plants, dayAt(0), seed.child)).json()).toMatchObject({
      status: 403,
    });
    expect((await skipped(plants, dayAt(0), seed.display)).status).toBe(403);
  });

  it("CHR-3: skips a member's chore in their name, with no points, until it's undone", async () => {
    const plants = ids.plants ?? "";
    const first = await skipped(plants, dayAt(0), seed.adult);
    expect(choreCompletionResultSchema.parse(await first.json()).completion).toMatchObject({
      memberId: seed.ids.child,
      status: "skipped",
    });
    // A replay changes nothing, and nor does completing it: the skip stands until it's undone.
    expect((await skipped(plants, dayAt(0), seed.adult)).status).toBe(200);
    const late = await write(complete, "complete", plants, dayAt(0), seed.child);
    expect(choreCompletionResultSchema.parse(await late.json()).completion?.status).toBe("skipped");
    expect(await balance(seed.ids.child)).toBe(0);
    const back = await write(undo, "undo", plants, dayAt(0), seed.child);
    expect(choreCompletionResultSchema.parse(await back.json()).completion).toBeNull();
    const done = await write(complete, "complete", plants, dayAt(0), seed.child);
    expect(choreCompletionResultSchema.parse(await done.json()).completion?.status).toBe("done");
    expect(await balance(seed.ids.child)).toBe(3);
  });

  it("CHR-3: skips anyone's chore in the skipper's name, and refuses a time already done", async () => {
    const cats = ids.cats ?? "";
    const morning = await skipped(cats, `${dayAt(0)}T07:30`, seed.elevatedAdmin);
    expect(choreCompletionResultSchema.parse(await morning.json()).completion).toMatchObject({
      memberId: seed.ids.admin,
      status: "skipped",
    });
    // Another adult skipping it too changes nothing.
    expect((await skipped(cats, `${dayAt(0)}T07:30`, seed.adult)).status).toBe(200);
    const evening = `${dayAt(0)}T18:00`;
    expect(
      (await write(complete, "complete", cats, evening, seed.display, seed.ids.child)).status,
    ).toBe(200);
    expect(await (await skipped(cats, evening, seed.adult)).json()).toMatchObject({
      status: 409,
      code: "already_done",
    });
  });

  it("CHR-3: refuses a day ahead", async () => {
    expect(await (await skipped(ids.plants ?? "", dayAt(1), seed.adult)).json()).toMatchObject({
      status: 422,
      code: "not_yet",
    });
  });

  // The point of skipping: a chore that rolls over doesn't come back tomorrow, and history doesn't call it missed.
  it("CHR-4, CHR-6: leaves a skipped time unowed, and neither due nor missed", async () => {
    const plants = ids.plants ?? "";
    expect((await skipped(plants, dayAt(-1), seed.adult)).status).toBe(200);
    const today = await choreDay(db, seed.adult);
    const owed = today.columns
      .find((column) => column.memberId === seed.ids.child)
      ?.occurrences.filter((occurrence) => occurrence.overdue)
      .map((occurrence) => occurrence.date.toString());
    expect(owed).toEqual([dayAt(-2)]);
    const history = await choreHistory(db, seed.adult, dateAt(-2), dateAt(-1));
    const child = history.members.find((member) => member.memberId === seed.ids.child);
    expect(child?.days.map((day) => day.due)).toEqual([1, 0]);
    expect(
      child?.missed.map((missed) => Temporal.PlainDate.compare(missed.date, dateAt(-2))),
    ).toEqual([0]);
  });
});
