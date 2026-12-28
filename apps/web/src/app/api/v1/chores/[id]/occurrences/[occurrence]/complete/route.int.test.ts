// route.int.test.ts: completing a chore's occurrence and undoing it (/complete and /undo): who may, who is credited,
// the points they earn and give back, and the states that make a replay change nothing.

// Anyone's chore needs someone named and is done once; a member does their own copy, a child never another's; a
// rotating chore is its turn's; a chore that requires approval waits without points; undo takes back what was
// credited, even below zero; and occurrences that aren't, or aren't yet, are refused.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { appendPoints, createChore, getDb, type Principal } from "@app/core";
import {
  choreCompletionResultSchema,
  newChoreSchema,
  nowInstant,
  type NewChoreBody,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../../../../events/test-support";
import { POST as undo } from "../undo/route";
import { POST as complete } from "./route";

vi.mock("@/server/principal", () => import("../../../../../events/test-support"));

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
  route: typeof complete,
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
const done = (choreId: string, occurrence: string, principal: Principal, memberId?: string) =>
  write(complete, "complete", choreId, occurrence, principal, memberId);
const undone = (choreId: string, occurrence: string, principal: Principal, memberId?: string) =>
  write(undo, "undo", choreId, occurrence, principal, memberId);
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
  ids.bed = await chore({
    title: "Make your bed",
    rrule: "FREQ=DAILY",
    startsOn: dayAt(-3),
    assigneeIds: [seed.ids.child, seed.ids.adult],
    points: 2,
  });
  // In turns from yesterday: the child yesterday, the adult today.
  ids.bins = await chore({
    title: "Bins out",
    rrule: "FREQ=DAILY",
    startsOn: dayAt(-1),
    rotation: "round_robin",
    assigneeIds: [seed.ids.child, seed.ids.adult],
    points: 5,
  });
  ids.tidy = await chore({
    title: "Tidy your room",
    rrule: "FREQ=DAILY",
    startsOn: dayAt(-3),
    assigneeIds: [seed.ids.child],
    points: 3,
    requiresApproval: true,
  });
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("/api/v1/chores/:id/occurrences/:occurrence/complete and /undo", () => {
  it("answers 401 without credentials", async () => {
    const occurrence = `${dayAt(0)}T07:30`;
    expect(
      (
        await call(
          complete,
          "POST",
          `/api/v1/chores/${ids.cats ?? ""}/occurrences/${occurrence}/complete`,
          {
            params: { id: ids.cats ?? "", occurrence },
            body: {},
          },
        )
      ).status,
    ).toBe(401);
  });

  // Feeding the cats, anyone's: a display names who did it, once (#535).
  it("CHR-3: credits anyone's chore to the member named, with its points, once", async () => {
    const morning = `${dayAt(0)}T07:30`;
    const cats = ids.cats ?? "";
    expect(await (await done(cats, morning, seed.display)).json()).toMatchObject({
      status: 422,
      code: "member_required",
    });
    const first = await done(cats, morning, seed.display, seed.ids.child);
    expect(first.status).toBe(200);
    expect(choreCompletionResultSchema.parse(await first.json()).completion).toMatchObject({
      memberId: seed.ids.child,
      status: "done",
    });
    // A replay changes nothing, and someone else can't do it again.
    expect((await done(cats, morning, seed.display, seed.ids.child)).status).toBe(200);
    expect(await (await done(cats, morning, seed.adult)).json()).toMatchObject({
      status: 409,
      code: "already_done",
    });
    expect(await balance(seed.ids.child)).toBe(1);
    const entry = await db.pointEntry.findFirstOrThrow({ where: { memberId: seed.ids.child } });
    expect(entry).toMatchObject({
      reason: "chore",
      refType: "chore_occurrence",
      refId: `${cats}/${morning}`,
    });
  });

  it("CHR-3: lets each assignee do their own copy, and never a child another's", async () => {
    const today = dayAt(0);
    const bed = ids.bed ?? "";
    expect((await done(bed, today, seed.child)).status).toBe(200);
    expect(await (await done(bed, today, seed.child, seed.ids.adult)).json()).toMatchObject({
      status: 403,
      code: "forbidden",
    });
    expect((await done(bed, today, seed.adult)).status).toBe(200);
    expect(await balance(seed.ids.child)).toBe(3);
  });

  it("CHR-1: credits a rotating chore to its turn only", async () => {
    const bins = ids.bins ?? "";
    expect(await (await done(bins, dayAt(0), seed.display, seed.ids.child)).json()).toMatchObject({
      status: 422,
      code: "not_assignee",
    });
    expect((await done(bins, dayAt(-1), seed.display, seed.ids.child)).status).toBe(200);
  });

  it("CHR-1: holds a chore that requires approval, without points", async () => {
    const tidy = ids.tidy ?? "";
    const before = await balance(seed.ids.child);
    const response = await done(tidy, dayAt(0), seed.child);
    expect(choreCompletionResultSchema.parse(await response.json()).completion?.status).toBe(
      "pending_approval",
    );
    expect(await balance(seed.ids.child)).toBe(before);
  });

  // RWD's acceptance: the points from the bed were spent, then the bed undone; the balance shows it plainly.
  it("RWD-1: undoes a completion after its points were spent, taking the balance below zero", async () => {
    const { child } = seed.ids;
    // Every point spent: the cats' 1, the bed's 2, and yesterday's bins' 5.
    const earned = await balance(child);
    expect(earned).toBe(8);
    await db.$transaction((tx) =>
      appendPoints(tx, seed.admin, { memberId: child, delta: -earned, reason: "redemption" }),
    );
    const response = await undone(ids.bed ?? "", dayAt(0), seed.child);
    expect(choreCompletionResultSchema.parse(await response.json()).completion).toBeNull();
    expect(await balance(child)).toBe(-2);
    // Undone already, it changes nothing.
    expect((await undone(ids.bed ?? "", dayAt(0), seed.child)).status).toBe(200);
    expect(await balance(child)).toBe(-2);
  });

  it("CHR-3: refuses a day ahead, a time the chore isn't due, and a paused chore", async () => {
    const cats = ids.cats ?? "";
    expect(await (await done(cats, `${dayAt(1)}T07:30`, seed.adult)).json()).toMatchObject({
      status: 422,
      code: "not_yet",
    });
    expect((await done(cats, `${dayAt(0)}T09:00`, seed.adult)).status).toBe(404);
    expect((await done(cats, dayAt(0), seed.adult)).status).toBe(404);
    await db.chore.update({ where: { id: ids.bed ?? "" }, data: { active: false } });
    expect((await done(ids.bed ?? "", dayAt(0), seed.adult)).status).toBe(404);
  });

  // A day before the turns restarted went to the first assignee, so a day another had already done could be done and
  // credited again (#1348). Now any assignee may do it, once.
  it("CHR-1: takes a day before a restart once, from any assignee, and refuses a second", async () => {
    const dishes = await chore({
      title: "Empty the dishwasher",
      rrule: "FREQ=DAILY",
      startsOn: dayAt(-5),
      assigneeIds: [seed.ids.child, seed.ids.adult],
      rotation: "round_robin",
      points: 2,
    });
    // dayAt(-2) was the adult's turn, and they did it; then the turns restart from today.
    expect((await done(dishes, dayAt(-2), seed.adult)).status).toBe(200);
    await db.chore.update({
      where: { id: dishes },
      data: { rotationStartedOn: new Date(`${dayAt(0)}T00:00:00Z`) },
    });
    const again = await done(dishes, dayAt(-2), seed.child);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: "already_done" });
    // The adult's own replay changes nothing, and a day nobody did is anyone's on the chore.
    expect((await done(dishes, dayAt(-2), seed.adult)).status).toBe(200);
    expect((await done(dishes, dayAt(-3), seed.adult)).status).toBe(200);
    expect(
      await db.choreCompletion.count({ where: { choreId: dishes, memberId: seed.ids.child } }),
    ).toBe(0);
  });

  // Anyone's chore took any id named: an unknown one answered 500, and a deactivated member or the contributor was
  // credited with points (#1349).
  it("CHR-3: credits anyone's chore only to an active member who does chores", async () => {
    const gone = await db.member.create({
      data: { name: "Ivy", color: "sky", role: "child", active: false },
    });
    for (const memberId of [
      gone.id,
      seed.ids.contributor,
      "0190f3a0-0000-7000-8000-0000000000ee",
    ]) {
      const response = await done(ids.cats ?? "", `${dayAt(0)}T18:00`, seed.display, memberId);
      expect(response.status, memberId).toBe(422);
      expect(await response.json()).toMatchObject({ code: "unknown_member" });
    }
  });
});
