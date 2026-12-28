// redemptions.int.test.ts: approving reward requests under concurrency, against a real Postgres: parallel approvals
// never take a balance below zero, approve a request once, or give away more than a limited reward has.

// This is SPEC RWD's acceptance test for redemptions.

// Each scenario races its approvals with Promise.all, so their transactions overlap on the database; the row locks
// in approveRedemption are what keep the outcome right, and these tests fail without them.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import type { Principal } from "../principal";
import { approveRedemption, requestReward } from "./redemptions";

const db = getDb();
let adult: Principal = { kind: "anonymous" };
let maya = "";
let leo = "";

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const sam = await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } });
  maya = (await db.member.create({ data: { name: "Maya", color: "lime", role: "child" } })).id;
  leo = (await db.member.create({ data: { name: "Leo", color: "sky", role: "child" } })).id;
  adult = { kind: "user", userId: "user-sam", memberId: sam.id, role: "adult" };
});

afterAll(async () => {
  await db.$disconnect();
});

/**
 * Gives a member points, as a starting balance.
 *
 * @param memberId - The member.
 * @param delta - How many.
 */
async function give(memberId: string, delta: number) {
  await db.pointEntry.create({
    data: { memberId, delta, reason: "adjustment", createdBy: "system" },
  });
}

/**
 * A member's balance, as the ledger sums it.
 *
 * @param memberId - The member.
 * @returns The sum of their entries.
 */
async function balance(memberId: string): Promise<number> {
  return (
    (await db.pointEntry.aggregate({ where: { memberId }, _sum: { delta: true } }))._sum.delta ?? 0
  );
}

/**
 * A reward.
 *
 * @param cost - Its cost.
 * @param quantityRemaining - Its limit, or null.
 * @returns Its id.
 */
async function reward(cost: number, quantityRemaining: number | null = null): Promise<string> {
  return (
    await db.reward.create({ data: { title: `Reward ${String(cost)}`, cost, quantityRemaining } })
  ).id;
}

/**
 * How the racing approvals came out.
 *
 * @param results - Promise.allSettled's.
 * @returns The approvals that went through, and the codes the others were refused with.
 */
function outcome(results: PromiseSettledResult<unknown>[]) {
  return {
    approved: results.filter((result) => result.status === "fulfilled").length,
    refused: results.flatMap((result) =>
      result.status === "rejected" ? [(result.reason as { code?: string }).code] : [],
    ),
  };
}

describe("approving reward requests at once", () => {
  it("RWD-4: spends no more than a member has, however many approvals race", async () => {
    await give(maya, 50);
    // Five requests of 20 each, asked while Maya could afford any one of them: 100 against a balance of 50.
    const requests = [];
    for (let n = 0; n < 5; n += 1) {
      requests.push(await requestReward(db, adult, await reward(20), { memberId: maya }));
    }
    const results = await Promise.allSettled(
      requests.map((request) => approveRedemption(db, adult, request.id)),
    );
    expect(outcome(results)).toEqual({
      approved: 2,
      refused: ["not_enough_points", "not_enough_points", "not_enough_points"],
    });
    expect(await balance(maya)).toBe(10);
    expect(await db.pointEntry.count({ where: { memberId: maya, reason: "redemption" } })).toBe(2);
  });

  it("RWD-4: approves one request once, when it's approved twice at once", async () => {
    await give(leo, 30);
    const request = await requestReward(db, adult, await reward(25), { memberId: leo });
    const results = await Promise.allSettled([
      approveRedemption(db, adult, request.id),
      approveRedemption(db, adult, request.id),
      approveRedemption(db, adult, request.id),
    ]);
    expect(outcome(results)).toEqual({
      approved: 1,
      refused: ["already_decided", "already_decided"],
    });
    expect(await balance(leo)).toBe(5);
    expect(await db.pointEntry.count({ where: { refType: "redemption", refId: request.id } })).toBe(
      1,
    );
  });

  it("RWD-3, RWD-4: gives the last of a limited reward to one member, when two are approved at once", async () => {
    await give(maya, 100);
    await give(leo, 100);
    const last = await reward(40, 1);
    const asked = [
      await requestReward(db, adult, last, { memberId: maya }),
      await requestReward(db, adult, last, { memberId: leo }),
    ];
    const before = (await balance(maya)) + (await balance(leo));
    const results = await Promise.allSettled(
      asked.map((request) => approveRedemption(db, adult, request.id)),
    );
    expect(outcome(results)).toEqual({ approved: 1, refused: ["sold_out"] });
    expect((await db.reward.findUniqueOrThrow({ where: { id: last } })).quantityRemaining).toBe(0);
    expect((await balance(maya)) + (await balance(leo))).toBe(before - 40);
  });
});
