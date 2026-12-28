// route.int.test.ts: /api/v1/rewards and /api/v1/rewards/:id: reading the household's reward catalog, and an adult's
// adding, changing, taking out of reach, and deleting a reward.

// A reward is for the members it names, who must earn points, or everyone; its cost is above zero and any limit at
// least zero, which the database enforces too; each write is audited and announced.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { rewardSchema, rewardsResponseSchema } from "@app/shared";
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
  call(POST, "POST", "/api/v1/rewards", { principal, body });
const patch = (id: string, body: unknown, principal = seed.adult) =>
  call(PATCH, "PATCH", `/api/v1/rewards/${id}`, { principal, body, params: { id } });
const remove = (id: string, principal = seed.adult) =>
  call(DELETE, "DELETE", `/api/v1/rewards/${id}`, { principal, params: { id } });
const rewards = async () =>
  rewardsResponseSchema.parse(
    await (await call(GET, "GET", "/api/v1/rewards", { principal: seed.display })).json(),
  );

/**
 * Waits for a notice naming a reward among those since `before`.
 *
 * @param before - How many notices had arrived before the write.
 * @param id - The reward.
 */
async function expectNotice(before: number, id: string) {
  await vi.waitFor(
    () => {
      expect(seed.notices.slice(before)).toContainEqual({ entities: ["reward"], ids: [id] });
    },
    { timeout: 5_000 },
  );
}

describe("/api/v1/rewards", () => {
  it("RWD-3: adds a reward for everyone, without a limit, audited and announced", async () => {
    const before = seed.notices.length;
    const response = await add({ title: "  Movie night ", emoji: "🎬", cost: 40 });
    expect(response.status).toBe(201);
    const reward = rewardSchema.parse(await response.json());
    expect(reward).toMatchObject({
      title: "Movie night",
      emoji: "🎬",
      photoId: null,
      photoUrl: null,
      cost: 40,
      quantityRemaining: null,
      active: true,
      memberIds: [],
    });
    await expectNotice(before, reward.id);
    expect(
      await db.auditLog.count({ where: { action: "reward.create", entityId: reward.id } }),
    ).toBe(1);
  });

  it("RWD-3: keeps who a reward is for, sorted, replaces them whole, and refuses a member who earns no points", async () => {
    const reward = rewardSchema.parse(
      await (
        await add({
          title: "Trampoline park",
          cost: 120,
          quantityRemaining: 1,
          memberIds: [seed.ids.child],
        })
      ).json(),
    );
    expect(reward.memberIds).toEqual([seed.ids.child]);
    expect(reward.quantityRemaining).toBe(1);

    const both = [seed.ids.adult, seed.ids.child].sort();
    const changed = rewardSchema.parse(
      await (await patch(reward.id, { memberIds: [seed.ids.child, seed.ids.adult] })).json(),
    );
    expect(changed.memberIds).toEqual(both);
    const everyone = rewardSchema.parse(await (await patch(reward.id, { memberIds: [] })).json());
    expect(everyone.memberIds).toEqual([]);

    for (const memberIds of [[seed.ids.contributor], ["0190f3a0-0000-7000-8000-00000000beef"]]) {
      const refused = await add({ title: "Nope", cost: 5, memberIds });
      expect(refused.status).toBe(422);
      expect(await refused.json()).toMatchObject({ code: "unknown_member" });
    }
  });

  it("lists every live reward cheapest first, those out of reach too, and leaves deleted ones out", async () => {
    const cheap = rewardSchema.parse(await (await add({ title: "Sticker", cost: 2 })).json());
    const paused = rewardSchema.parse(await (await patch(cheap.id, { active: false })).json());
    expect(paused.active).toBe(false);
    const gone = rewardSchema.parse(await (await add({ title: "Gone", cost: 3 })).json());
    expect((await remove(gone.id)).status).toBe(204);

    const list = await rewards();
    expect(list.map((reward) => reward.cost)).toEqual(
      [...list.map((reward) => reward.cost)].sort((a, b) => a - b),
    );
    expect(list.map((reward) => reward.id)).toContain(cheap.id);
    expect(list.map((reward) => reward.id)).not.toContain(gone.id);
    expect((await remove(gone.id)).status).toBe(404);
    expect((await patch(gone.id, { cost: 4 })).status).toBe(404);
  });

  it("refuses a cost of nothing, a negative limit, and a picture that isn't a library photo", async () => {
    expect((await add({ title: "Free", cost: 0 })).status).toBe(400);
    expect((await add({ title: "Odd", cost: 5, quantityRemaining: -1 })).status).toBe(400);
    const picture = await add({
      title: "Pic",
      cost: 5,
      photoId: "0190f3a0-0000-7000-8000-00000000cafe",
    });
    expect(picture.status).toBe(422);
    expect(await picture.json()).toMatchObject({ code: "unknown_photo" });
  });

  // The CHECKs hold whatever a write sends, as a redemption's approval will rely on (RWD-4).
  it("keeps the cost above zero and the limit at or above it in the database", async () => {
    const reward = rewardSchema.parse(await (await add({ title: "Check", cost: 5 })).json());
    await expect(
      db.reward.update({ where: { id: reward.id }, data: { quantityRemaining: -1 } }),
    ).rejects.toThrow();
    await expect(
      db.reward.update({ where: { id: reward.id }, data: { cost: 0 } }),
    ).rejects.toThrow();
  });

  it("MEM-1: reads for every member but the contributor and every display; writes for adults; deletes for those who may", async () => {
    expect((await call(GET, "GET", "/api/v1/rewards")).status).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/rewards", { principal })).status).toBe(200);
    }
    expect(
      (await call(GET, "GET", "/api/v1/rewards", { principal: seed.contributor })).status,
    ).toBe(403);

    for (const principal of [seed.child, seed.display, seed.contributor]) {
      expect((await add({ title: "Mine", cost: 1 }, principal)).status).toBe(403);
    }
    const reward = rewardSchema.parse(await (await add({ title: "Ours", cost: 1 })).json());
    for (const principal of [seed.child, seed.display, seed.contributor]) {
      expect((await patch(reward.id, { cost: 2 }, principal)).status).toBe(403);
      expect((await remove(reward.id, principal)).status).toBe(403);
    }
    expect((await remove(reward.id, seed.admin)).status).toBe(204);
  });
});
