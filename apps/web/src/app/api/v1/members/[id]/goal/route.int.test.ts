// route.int.test.ts: /api/v1/members/:id/goal: pinning and unpinning a member's savings goal, and the goal in the
// day of chores, beside the balance, for as long as its reward is live and for them.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { choreDaySchema, savingsGoalSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as day } from "../../../chores/occurrences/route";
import { call, seedCalendar, type EventSeed } from "../../../events/test-support";
import { DELETE, PUT } from "./route";

vi.mock("@/server/principal", () => import("../../../events/test-support"));

let seed: EventSeed;
const db = getDb();

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * A reward, straight into the table.
 *
 * @param memberIds - Who it's for; everyone when empty.
 * @returns Its id.
 */
async function reward(memberIds: string[] = []): Promise<string> {
  const row = await db.reward.create({
    data: {
      title: "Movie night",
      emoji: "🎬",
      cost: 40,
      members: { create: memberIds.map((memberId) => ({ memberId })) },
    },
  });
  return row.id;
}

const pin = (memberId: string, rewardId: string, principal: Principal = seed.child) =>
  call(PUT, "PUT", `/api/v1/members/${memberId}/goal`, {
    principal,
    body: { rewardId },
    params: { id: memberId },
  });
const unpin = (memberId: string, principal: Principal = seed.child) =>
  call(DELETE, "DELETE", `/api/v1/members/${memberId}/goal`, {
    principal,
    params: { id: memberId },
  });
const goals = async () =>
  choreDaySchema.parse(
    await (
      await call(day, "GET", "/api/v1/chores/occurrences", { principal: seed.display })
    ).json(),
  ).goals;

describe("/api/v1/members/:id/goal", () => {
  it("RWD-5: pins a goal, replaces it, and shows it in the day of chores", async () => {
    const movie = await reward();
    const response = await pin(seed.ids.child, movie);
    expect(response.status).toBe(200);
    expect(savingsGoalSchema.parse(await response.json())).toEqual({
      rewardId: movie,
      title: "Movie night",
      emoji: "🎬",
      photoUrl: null,
      cost: 40,
    });
    expect((await goals())[seed.ids.child]?.rewardId).toBe(movie);

    const other = await reward([seed.ids.child]);
    expect((await pin(seed.ids.child, other)).status).toBe(200);
    expect((await goals())[seed.ids.child]?.rewardId).toBe(other);
    expect(await db.savingsGoal.count({ where: { memberId: seed.ids.child } })).toBe(1);
  });

  // A goal isn't cleared when its reward changes; it simply stops showing.
  it("RWD-5: shows no goal once its reward is deleted, or no longer for them", async () => {
    const gone = await reward();
    await pin(seed.ids.adult, gone, seed.adult);
    expect((await goals())[seed.ids.adult]).toBeDefined();
    await db.reward.update({ where: { id: gone }, data: { deletedAt: new Date() } });
    expect((await goals())[seed.ids.adult]).toBeUndefined();

    const theirs = await reward();
    await pin(seed.ids.adult, theirs, seed.adult);
    await db.rewardMember.create({ data: { rewardId: theirs, memberId: seed.ids.child } });
    expect((await goals())[seed.ids.adult]).toBeUndefined();
  });

  it("unpins, again without harm", async () => {
    await pin(seed.ids.child, await reward());
    expect((await unpin(seed.ids.child)).status).toBe(204);
    expect((await goals())[seed.ids.child]).toBeUndefined();
    expect((await unpin(seed.ids.child)).status).toBe(204);
  });

  it("refuses a reward that isn't for them, a deleted one, and a member who earns no points", async () => {
    const response = await pin(seed.ids.child, await reward([seed.ids.adult]));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "not_eligible" });
    expect((await pin(seed.ids.contributor, await reward(), seed.display)).status).toBe(422);
    expect((await pin(seed.ids.child, "0190f3a0-0000-7000-8000-00000000dead")).status).toBe(404);
  });

  it("MEM-1: a child pins their own, a display anyone's, the contributor no one's", async () => {
    const movie = await reward();
    expect((await pin(seed.ids.adult, movie, seed.child)).status).toBe(403);
    expect((await unpin(seed.ids.adult, seed.child)).status).toBe(403);
    expect((await pin(seed.ids.child, movie, seed.contributor)).status).toBe(403);
    expect((await pin(seed.ids.child, movie, seed.display)).status).toBe(200);
  });

  it("RWD-8: refuses a goal while points are switched off", async () => {
    const household = await db.household.findFirstOrThrow();
    await db.household.update({
      where: { id: household.id },
      data: { settings: { ...(household.settings as object), points: false } },
    });
    const response = await pin(seed.ids.child, await reward());
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "points_off" });
  });
});
