// columns.test.ts: the Rewards screen's choices: which rewards show in whose column, the waiting requests, and who
// may ask for whom.

import type { Redemption, Reward } from "@app/shared";
import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { mayRequest, maySaveFor, oldestFirst, rewardsFor, waitingKeys } from "./columns";

const MAYA = "019a0000-de30-7000-8001-000000000003";
const LEO = "019a0000-de30-7000-8001-000000000004";

/**
 * A reward.
 *
 * @param id - Its id's last digit.
 * @param fields - What differs from the default.
 * @returns It.
 */
function reward(id: number, fields: Partial<Reward> = {}): Reward {
  return {
    id: `019a0000-de30-7000-8019-00000000000${String(id)}`,
    title: `Reward ${String(id)}`,
    emoji: null,
    photoId: null,
    photoUrl: null,
    cost: 10 * id,
    quantityRemaining: null,
    active: true,
    memberIds: [],
    ...fields,
  };
}

describe("rewardsFor", () => {
  it("shows a member's own rewards and everyone's, leaving out those out of reach", () => {
    const everyone = reward(1);
    const mayas = reward(2, { memberIds: [MAYA] });
    const paused = reward(3, { active: false });
    const soldOut = reward(4, { quantityRemaining: 0 });
    const catalog = [everyone, mayas, paused, soldOut];
    expect(rewardsFor(catalog, MAYA)).toEqual([everyone, mayas, soldOut]);
    expect(rewardsFor(catalog, LEO)).toEqual([everyone, soldOut]);
    // Those who change rewards see one out of reach too, to bring it back.
    expect(rewardsFor(catalog, LEO, true)).toEqual([everyone, paused, soldOut]);
  });
});

describe("waitingKeys", () => {
  it("keys the requests that wait, and only those", () => {
    const base = {
      reward: { title: "x", emoji: null, photoUrl: null },
      cost: 10,
      requestedAt: Temporal.Instant.from("2031-03-12T07:30:00Z"),
      decidedByMemberId: null,
      decidedAt: null,
      fulfilledAt: null,
    };
    const waiting: Redemption = {
      ...base,
      id: "a",
      rewardId: "r1",
      memberId: MAYA,
      status: "requested",
    };
    const done: Redemption = {
      ...base,
      id: "b",
      rewardId: "r2",
      memberId: MAYA,
      status: "approved",
    };
    expect([...waitingKeys([waiting, done])]).toEqual([`${MAYA}/r1`]);
  });
});

describe("oldestFirst", () => {
  // The server reads newest first; a queue answers the first asked first.
  it("orders requests by when they were asked, the first first", () => {
    const at = (time: string) => Temporal.Instant.from(`2031-03-12T${time}:00Z`);
    const request = (id: string, time: string): Redemption => ({
      id,
      rewardId: "r",
      reward: { title: "x", emoji: null, photoUrl: null },
      memberId: MAYA,
      status: "requested",
      cost: 10,
      requestedAt: at(time),
      decidedByMemberId: null,
      decidedAt: null,
      fulfilledAt: null,
    });
    const newestFirst = [request("c", "09:00"), request("b", "08:00"), request("a", "07:00")];
    expect(oldestFirst(newestFirst).map((entry) => entry.id)).toEqual(["a", "b", "c"]);
    expect(newestFirst.map((entry) => entry.id)).toEqual(["c", "b", "a"]);
  });
});

describe("mayRequest", () => {
  it("lets a display and adults ask for anyone, and a child only for themselves", () => {
    expect(mayRequest("display", null, null, MAYA)).toBe(true);
    expect(mayRequest("app", "adult", LEO, MAYA)).toBe(true);
    expect(mayRequest("app", "admin", null, MAYA)).toBe(true);
    expect(mayRequest("app", "child", MAYA, MAYA)).toBe(true);
    expect(mayRequest("app", "child", LEO, MAYA)).toBe(false);
    expect(mayRequest("app", "contributor", MAYA, MAYA)).toBe(false);
  });
});

describe("maySaveFor (RWD-5)", () => {
  // An adult sees a reward out of reach, faded, to bring it back; it was offered as a goal there too.
  it("offers Save for this only on a reward in reach, to those who may ask for it", () => {
    expect(maySaveFor(reward(1), true, false)).toBe(true);
    expect(maySaveFor(reward(1, { active: false }), true, false)).toBe(false);
    expect(maySaveFor(reward(1), false, false)).toBe(false);
  });

  it("still lets a goal taken out of reach be unpinned", () => {
    expect(maySaveFor(reward(1, { active: false }), true, true)).toBe(true);
    expect(maySaveFor(reward(1, { active: false }), false, true)).toBe(false);
  });
});
