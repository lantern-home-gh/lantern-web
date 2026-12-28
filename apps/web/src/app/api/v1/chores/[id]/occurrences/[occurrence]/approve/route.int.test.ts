// route.int.test.ts: approving a chore's waiting completion (/approve) and listing what waits (/chores/approvals): who
// may decide, the points that come with an approval and only once, a decline by undo, and what a display is shown.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { createChore, getDb, type Principal } from "@app/core";
import {
  choreApprovalsSchema,
  choreCompletionResultSchema,
  newChoreSchema,
  nowInstant,
  type NewChoreBody,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../../../../events/test-support";
import { GET as approvals } from "../../../../approvals/route";
import { POST as complete } from "../complete/route";
import { POST as undo } from "../undo/route";
import { POST as approve } from "./route";

vi.mock("@/server/principal", () => import("../../../../../events/test-support"));

let seed: EventSeed;
let elevated: Principal;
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
) =>
  call(route, "POST", `/api/v1/chores/${choreId}/occurrences/${occurrence}/${verb}`, {
    principal,
    params: { id: choreId, occurrence },
    body: {},
  });
const balance = async (memberId: string) =>
  (await db.pointEntry.aggregate({ where: { memberId }, _sum: { delta: true } }))._sum.delta ?? 0;
const waiting = async (principal: Principal) =>
  choreApprovalsSchema.parse(
    await (await call(approvals, "GET", "/api/v1/chores/approvals", { principal })).json(),
  );

beforeAll(async () => {
  seed = await seedCalendar();
  timeZone = (await db.household.findFirstOrThrow()).timezone;
  elevated = {
    kind: "device-elevated",
    deviceId: "0190f3a0-0000-7000-8000-0000000000d1",
    memberId: seed.ids.adult,
    role: "adult",
  };
  const needsApproval = {
    rrule: "FREQ=DAILY",
    startsOn: dayAt(-3),
    assigneeIds: [seed.ids.child],
    requiresApproval: true,
  };
  ids.tidy = await chore({ ...needsApproval, title: "Tidy your room", points: 3 });
  ids.pills = await chore({ ...needsApproval, title: "Vitamins", points: 1, showOnDisplay: false });
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("/api/v1/chores/:id/occurrences/:occurrence/approve and /api/v1/chores/approvals", () => {
  it("answers 401 without credentials", async () => {
    const tidy = ids.tidy ?? "";
    const occurrence = dayAt(0);
    expect(
      (
        await call(approve, "POST", `/api/v1/chores/${tidy}/occurrences/${occurrence}/approve`, {
          params: { id: tidy, occurrence },
          body: {},
        })
      ).status,
    ).toBe(401);
    expect((await call(approvals, "GET", "/api/v1/chores/approvals", {})).status).toBe(401);
  });

  it("CHR-1, RWD-1: a child's completion waits in the queue, and an adult's approval credits its points once", async () => {
    const tidy = ids.tidy ?? "";
    const before = await balance(seed.ids.child);
    await write(complete, "complete", tidy, dayAt(-1), seed.child);
    expect(await waiting(seed.adult)).toEqual([
      expect.objectContaining({
        choreId: tidy,
        key: dayAt(-1),
        memberId: seed.ids.child,
        points: 3,
      }),
    ]);
    expect(await balance(seed.ids.child)).toBe(before);

    const approved = await write(approve, "approve", tidy, dayAt(-1), seed.adult);
    expect(choreCompletionResultSchema.parse(await approved.json()).completion?.status).toBe(
      "approved",
    );
    expect(await balance(seed.ids.child)).toBe(before + 3);
    // A replay changes nothing, and the queue is empty.
    expect((await write(approve, "approve", tidy, dayAt(-1), seed.adult)).status).toBe(200);
    expect(await balance(seed.ids.child)).toBe(before + 3);
    expect(await waiting(seed.adult)).toEqual([]);
    // Undone after approval, the points go back.
    await write(undo, "undo", tidy, dayAt(-1), seed.adult);
    expect(await balance(seed.ids.child)).toBe(before);
  });

  it("MEM-1: a child, the contributor, and a plain display can't approve; a display with an adult's PIN can", async () => {
    const tidy = ids.tidy ?? "";
    await write(complete, "complete", tidy, dayAt(0), seed.child);
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await write(approve, "approve", tidy, dayAt(0), principal)).status).toBe(403);
    }
    expect((await write(approve, "approve", tidy, dayAt(0), elevated)).status).toBe(200);
  });

  it("CHR-1: a decline is an undo: the waiting completion goes, with nothing to give back", async () => {
    const tidy = ids.tidy ?? "";
    const before = await balance(seed.ids.child);
    await write(complete, "complete", tidy, dayAt(-2), seed.child);
    await write(undo, "undo", tidy, dayAt(-2), seed.adult);
    expect(await balance(seed.ids.child)).toBe(before);
    expect((await waiting(seed.adult)).some((entry) => entry.key === dayAt(-2))).toBe(false);
  });

  it("answers 404 for an occurrence with nothing done", async () => {
    expect((await write(approve, "approve", ids.tidy ?? "", dayAt(-3), seed.adult)).status).toBe(
      404,
    );
  });

  // A task kept off the displays (#535) stays off them in the queue too.
  it("CHR-3: leaves a chore kept off displays out of a display's queue", async () => {
    const pills = ids.pills ?? "";
    await write(complete, "complete", pills, dayAt(0), seed.child);
    expect((await waiting(seed.adult)).some((entry) => entry.choreId === pills)).toBe(true);
    expect((await waiting(seed.display)).some((entry) => entry.choreId === pills)).toBe(false);
  });

  // Approving and sending back went through the checks for doing a chore, so once it was paused (or moved off that
  // day) its waiting completion could be neither, and its points were stuck (#1349).
  it("CHR-1: approves and sends back a waiting completion once its chore is paused", async () => {
    const dishes = await chore({
      title: "Dry the dishes",
      rrule: "FREQ=DAILY",
      startsOn: dayAt(-3),
      assigneeIds: [seed.ids.child],
      requiresApproval: true,
      points: 2,
    });
    await write(complete, "complete", dishes, dayAt(-1), seed.child);
    await write(complete, "complete", dishes, dayAt(0), seed.child);
    await db.chore.update({ where: { id: dishes }, data: { active: false } });
    const before = await balance(seed.ids.child);
    expect((await write(approve, "approve", dishes, dayAt(-1), seed.adult)).status).toBe(200);
    expect(await balance(seed.ids.child)).toBe(before + 2);
    expect((await write(undo, "undo", dishes, dayAt(0), seed.adult)).status).toBe(200);
    expect(await db.choreCompletion.count({ where: { choreId: dishes } })).toBe(1);
  });
});
