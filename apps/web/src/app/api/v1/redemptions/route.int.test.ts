// route.int.test.ts: reward requests through the routes: asking (/rewards/:id/redemptions), the list, approving,
// denying, handing over, and withdrawing, with each refusal and who may do what.

// A child asks only for themselves and a display for anyone; only adults decide; asking needs the reward to be for
// them, in reach, not sold out, and affordable; approving spends the points and is audited; points switched off stop
// both. The concurrency of approvals is packages/core/src/rewards/redemptions.int.test.ts's.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { redemptionSchema, redemptionsResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { POST as ask } from "../rewards/[id]/redemptions/route";
import { POST as approve } from "./[id]/approve/route";
import { POST as deny } from "./[id]/deny/route";
import { POST as fulfil } from "./[id]/fulfil/route";
import { DELETE as withdraw } from "./[id]/route";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
const db = getDb();

beforeAll(async () => {
  seed = await seedCalendar();
  await db.pointEntry.createMany({
    data: [seed.ids.child, seed.ids.adult].map((memberId) => ({
      memberId,
      delta: 100,
      reason: "adjustment" as const,
      createdBy: "system",
    })),
  });
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * A reward, straight into the table.
 *
 * @param fields - Its cost, limit, whether it's active, and who it's for.
 * @param fields.cost - Its cost, 10 by default.
 * @param fields.quantityRemaining - Its limit, none by default.
 * @param fields.active - Whether it's in reach, as by default.
 * @param fields.memberIds - Who it's for, everyone by default.
 * @returns Its id.
 */
async function reward(
  fields: {
    cost?: number;
    quantityRemaining?: number | null;
    active?: boolean;
    memberIds?: string[];
  } = {},
): Promise<string> {
  const row = await db.reward.create({
    data: {
      title: "Movie night",
      cost: fields.cost ?? 10,
      quantityRemaining: fields.quantityRemaining ?? null,
      active: fields.active ?? true,
      members: { create: (fields.memberIds ?? []).map((memberId) => ({ memberId })) },
    },
  });
  return row.id;
}

const request = (rewardId: string, memberId: string, principal: Principal = seed.child) =>
  call(ask, "POST", `/api/v1/rewards/${rewardId}/redemptions`, {
    principal,
    body: { memberId },
    params: { id: rewardId },
  });
const act = (
  handler: typeof approve,
  name: string,
  id: string,
  principal: Principal = seed.adult,
) => call(handler, "POST", `/api/v1/redemptions/${id}/${name}`, { principal, params: { id } });
const asked = async (
  rewardId: string,
  memberId = seed.ids.child,
  principal: Principal = seed.child,
) => {
  const response = await request(rewardId, memberId, principal);
  expect(response.status).toBe(201);
  return redemptionSchema.parse(await response.json());
};

/**
 * Expects a refusal with its status and code.
 *
 * @param response - The response.
 * @param status - The status expected.
 * @param code - The problem's code expected.
 */
async function refused(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ code });
}

describe("asking for a reward", () => {
  it("RWD-4: asks for the member, at the reward's cost, spending nothing", async () => {
    const id = await reward({ cost: 30 });
    const redemption = await asked(id);
    expect(redemption).toMatchObject({
      rewardId: id,
      reward: { title: "Movie night", emoji: null, photoUrl: null },
      memberId: seed.ids.child,
      status: "requested",
      cost: 30,
      decidedByMemberId: null,
    });
    expect(await db.pointEntry.count({ where: { reason: "redemption" } })).toBe(0);
    await refused(await request(id, seed.ids.child), 409, "already_requested");
  });

  it("MEM-1: a child asks only for themselves, a display for anyone, the contributor never", async () => {
    const id = await reward();
    expect((await request(id, seed.ids.adult, seed.child)).status).toBe(403);
    expect((await request(id, seed.ids.child, seed.contributor)).status).toBe(403);
    expect(
      (await call(ask, "POST", `/api/v1/rewards/${id}/redemptions`, { body: {}, params: { id } }))
        .status,
    ).toBe(401);
    await asked(id, seed.ids.adult, seed.display);
  });

  it("refuses a reward that isn't for them, out of reach, sold out, too dear, or deleted", async () => {
    await refused(
      await request(await reward({ memberIds: [seed.ids.adult] }), seed.ids.child),
      422,
      "not_eligible",
    );
    await refused(
      await request(await reward(), seed.ids.contributor, seed.display),
      422,
      "not_eligible",
    );
    await refused(
      await request(await reward({ active: false }), seed.ids.child),
      409,
      "unavailable",
    );
    await refused(
      await request(await reward({ quantityRemaining: 0 }), seed.ids.child),
      409,
      "sold_out",
    );
    await refused(
      await request(await reward({ cost: 1000 }), seed.ids.child),
      409,
      "not_enough_points",
    );
    const gone = await reward();
    await db.reward.update({ where: { id: gone }, data: { deletedAt: new Date() } });
    expect((await request(gone, seed.ids.child)).status).toBe(404);
  });
});

describe("answering a request", () => {
  it("RWD-4: an adult's approval spends the cost and takes one from the limit, audited; handing over follows", async () => {
    const id = await reward({ cost: 15, quantityRemaining: 2 });
    const redemption = await asked(id);
    for (const principal of [seed.child, seed.display, seed.contributor]) {
      expect((await act(approve, "approve", redemption.id, principal)).status).toBe(403);
    }
    await refused(await act(fulfil, "fulfil", redemption.id), 409, "not_approved");

    const response = await act(approve, "approve", redemption.id);
    expect(response.status).toBe(200);
    expect(redemptionSchema.parse(await response.json())).toMatchObject({
      status: "approved",
      decidedByMemberId: seed.ids.adult,
    });
    expect(
      await db.pointEntry.findFirstOrThrow({
        where: { refType: "redemption", refId: redemption.id },
      }),
    ).toMatchObject({ memberId: seed.ids.child, delta: -15, reason: "redemption" });
    expect((await db.reward.findUniqueOrThrow({ where: { id } })).quantityRemaining).toBe(1);
    expect(
      await db.auditLog.count({ where: { action: "redemption.approve", entityId: redemption.id } }),
    ).toBe(1);

    await refused(await act(deny, "deny", redemption.id), 409, "already_decided");
    await refused(
      await call(withdraw, "DELETE", `/api/v1/redemptions/${redemption.id}`, {
        principal: seed.child,
        params: { id: redemption.id },
      }),
      409,
      "already_decided",
    );
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const given = await act(fulfil, "fulfil", redemption.id);
      expect(redemptionSchema.parse(await given.json()).status).toBe("fulfilled");
    }
  });

  it("RWD-4: denying spends nothing, and a reward deleted since can't be approved", async () => {
    const denied = await asked(await reward());
    const response = await act(deny, "deny", denied.id);
    expect(redemptionSchema.parse(await response.json())).toMatchObject({ status: "denied" });
    expect(await db.pointEntry.count({ where: { refId: denied.id } })).toBe(0);

    const id = await reward();
    const late = await asked(id);
    await db.reward.update({ where: { id }, data: { deletedAt: new Date() } });
    await refused(await act(approve, "approve", late.id), 409, "unavailable");
    expect((await act(approve, "approve", "0190f3a0-0000-7000-8000-00000000dead")).status).toBe(
      404,
    );
  });

  it("lists requests newest first, by status, for everyone but the contributor", async () => {
    const all = redemptionsResponseSchema.parse(
      await (await call(GET, "GET", "/api/v1/redemptions", { principal: seed.display })).json(),
    );
    expect(all.length).toBeGreaterThan(3);
    expect(all.map((entry) => entry.requestedAt.epochMilliseconds)).toEqual(
      all.map((entry) => entry.requestedAt.epochMilliseconds).sort((a, b) => b - a),
    );
    const waiting = redemptionsResponseSchema.parse(
      await (
        await call(GET, "GET", "/api/v1/redemptions?status=requested", { principal: seed.child })
      ).json(),
    );
    expect(waiting.every((entry) => entry.status === "requested")).toBe(true);
    expect(
      (await call(GET, "GET", "/api/v1/redemptions", { principal: seed.contributor })).status,
    ).toBe(403);
  });
});

describe("withdrawing and points off", () => {
  it("RWD-4: the member withdraws a waiting request; someone else's child can't", async () => {
    const redemption = await asked(await reward(), seed.ids.adult, seed.adult);
    const path = `/api/v1/redemptions/${redemption.id}`;
    const params = { id: redemption.id };
    expect((await call(withdraw, "DELETE", path, { principal: seed.child, params })).status).toBe(
      403,
    );
    expect((await call(withdraw, "DELETE", path, { principal: seed.adult, params })).status).toBe(
      204,
    );
    expect((await call(withdraw, "DELETE", path, { principal: seed.adult, params })).status).toBe(
      404,
    );
  });

  it("RWD-8: with points switched off, nothing is asked for or approved", async () => {
    const id = await reward();
    const waiting = await asked(id);
    const household = await db.household.findFirstOrThrow();
    await db.household.update({
      where: { id: household.id },
      data: { settings: { ...(household.settings as object), points: false } },
    });
    await refused(await request(await reward(), seed.ids.child), 409, "points_off");
    await refused(await act(approve, "approve", waiting.id), 409, "points_off");
    expect((await act(deny, "deny", waiting.id)).status).toBe(200);
  });
});
