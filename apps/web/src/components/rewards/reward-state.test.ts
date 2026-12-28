// reward-state.test.ts: a reward card's state for each standing, and a goal's progress for balances below zero, short
// of the cost, and past it.

import { describe, expect, it } from "vitest";
import { goalProgress, rewardCardState } from "./reward-state";

const REWARD = { cost: 40, quantityRemaining: null, active: true, balance: 50, requested: false };

describe("rewardCardState", () => {
  it("offers a reward they can afford, and says how many more stars one needs", () => {
    expect(rewardCardState(REWARD)).toEqual({ kind: "available" });
    expect(rewardCardState({ ...REWARD, balance: 40 })).toEqual({ kind: "available" });
    expect(rewardCardState({ ...REWARD, balance: 12 })).toEqual({ kind: "short", short: 28 });
    // Below zero, after a chore was undone once its points were spent (RWD-1).
    expect(rewardCardState({ ...REWARD, balance: -5 })).toEqual({ kind: "short", short: 45 });
  });

  it("shows a waiting request first, then out of reach, then sold out", () => {
    expect(rewardCardState({ ...REWARD, requested: true, active: false })).toEqual({
      kind: "requested",
    });
    expect(rewardCardState({ ...REWARD, active: false, quantityRemaining: 0 })).toEqual({
      kind: "unavailable",
    });
    expect(rewardCardState({ ...REWARD, quantityRemaining: 0, balance: 0 })).toEqual({
      kind: "soldOut",
    });
    expect(rewardCardState({ ...REWARD, quantityRemaining: 1 })).toEqual({ kind: "available" });
  });
});

describe("goalProgress", () => {
  it("counts the balance toward the cost, from nothing to all of it", () => {
    expect(goalProgress(12, 40)).toEqual({ saved: 12, percent: 30, reached: false });
    expect(goalProgress(-8, 40)).toEqual({ saved: 0, percent: 0, reached: false });
    expect(goalProgress(55, 40)).toEqual({ saved: 40, percent: 100, reached: true });
    // 39 of 40 is 97.5%, shown as 97: full only once it's reached.
    expect(goalProgress(39, 40)).toEqual({ saved: 39, percent: 97, reached: false });
  });
});
