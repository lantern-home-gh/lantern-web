// points-off.int.test.ts: a household with points switched off: completions and approvals credit nothing, bonuses are
// refused, and what was earned before is still there when points are back on.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { createChore, getDb, type Principal } from "@app/core";
import { newChoreSchema, nowInstant, type NewChoreBody } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as approve } from "../chores/[id]/occurrences/[occurrence]/approve/route";
import { POST as complete } from "../chores/[id]/occurrences/[occurrence]/complete/route";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { POST as adjust } from "./adjustments/route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
const db = getDb();
let today = "";
const ids: Record<string, string> = {};

const balance = async (memberId: string) =>
  (await db.pointEntry.aggregate({ where: { memberId }, _sum: { delta: true } }))._sum.delta ?? 0;
const switchPoints = (on: boolean) =>
  db.$executeRaw`UPDATE "household" SET "settings" = "settings" || jsonb_build_object('points', ${on}::boolean)`;
const write = (route: typeof complete, verb: string, choreId: string, principal: Principal) =>
  call(route, "POST", `/api/v1/chores/${choreId}/occurrences/${today}/${verb}`, {
    principal,
    params: { id: choreId, occurrence: today },
    body: {},
  });
const bonus = (delta: number) =>
  call(adjust, "POST", "/api/v1/points/adjustments", {
    principal: seed.adult,
    body: { memberId: seed.ids.child, delta, note: "Well done" },
  });

beforeAll(async () => {
  seed = await seedCalendar();
  const { timezone } = await db.household.findFirstOrThrow();
  today = nowInstant().toZonedDateTimeISO(timezone).toPlainDate().toString();
  const chore = async (body: NewChoreBody) =>
    (await createChore(db, seed.adult, newChoreSchema.parse(body))).id;
  const daily = { rrule: "FREQ=DAILY", startsOn: today, assigneeIds: [seed.ids.child] };
  ids.bed = await chore({ ...daily, title: "Make your bed", points: 2 });
  ids.tidy = await chore({ ...daily, title: "Tidy your room", points: 3, requiresApproval: true });
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("points switched off", () => {
  it("RWD-8: completions and approvals credit nothing, bonuses are refused, and the earlier balance stays", async () => {
    expect((await bonus(5)).status).toBe(201);
    await switchPoints(false);
    expect((await write(complete, "complete", ids.bed ?? "", seed.child)).status).toBe(200);
    await write(complete, "complete", ids.tidy ?? "", seed.child);
    expect((await write(approve, "approve", ids.tidy ?? "", seed.adult)).status).toBe(200);
    expect(await balance(seed.ids.child)).toBe(5);

    const refused = await bonus(1);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "points_off" });

    await switchPoints(true);
    expect(await balance(seed.ids.child)).toBe(5);
  });
});
