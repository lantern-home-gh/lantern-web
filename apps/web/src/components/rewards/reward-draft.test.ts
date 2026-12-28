// reward-draft.test.ts: a reward's draft: a new one's values, a stored one read in, the check before saving, and the
// bodies each save sends, a change carrying only what changed.

import type { Reward } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  emptyRewardDraft,
  newRewardBody,
  rewardDraftError,
  rewardDraftOf,
  rewardUpdateOf,
} from "./reward-draft";

const MAYA = "019a0000-de30-7000-8001-000000000003";
const LEO = "019a0000-de30-7000-8001-000000000004";
const ID = "019a0000-de30-7000-8019-000000000001";

const STORED: Reward = {
  id: ID,
  title: "Movie night pick",
  emoji: "🎬",
  photoId: null,
  photoUrl: null,
  cost: 40,
  quantityRemaining: null,
  active: true,
  memberIds: [LEO, MAYA],
};

describe("the draft", () => {
  it("starts a new reward for everyone at 10 stars, without a limit, and makes its body", () => {
    const draft = { ...emptyRewardDraft(), title: "  Dessert pick ", emoji: "🍨" };
    expect(rewardDraftError(draft)).toBeNull();
    expect(newRewardBody(draft, ID)).toEqual({
      id: ID,
      title: "Dessert pick",
      emoji: "🍨",
      photoId: null,
      cost: 10,
      quantityRemaining: null,
      memberIds: [],
    });
  });

  it("needs a title, a cost of at least a star, and a count while limited", () => {
    const draft = { ...emptyRewardDraft(), title: "Trip" };
    expect(rewardDraftError({ ...draft, title: " " })).toBe("title");
    for (const cost of ["0", "", "1.5", "-3", "100001"]) {
      expect(rewardDraftError({ ...draft, cost }), cost).toBe("cost");
    }
    expect(rewardDraftError({ ...draft, limited: true, quantity: "" })).toBe("quantity");
    expect(rewardDraftError({ ...draft, limited: true, quantity: "0" })).toBeNull();
    // A count typed while not limited isn't checked or sent.
    expect(rewardDraftError({ ...draft, quantity: "x" })).toBeNull();
  });
});

describe("rewardUpdateOf", () => {
  it("sends nothing for a reward read in and left alone, members in any order", () => {
    const draft = rewardDraftOf(STORED);
    expect(rewardUpdateOf(STORED, { ...draft, memberIds: [MAYA, LEO] })).toBeNull();
  });

  it("sends only the fields that changed", () => {
    const draft = rewardDraftOf(STORED);
    expect(rewardUpdateOf(STORED, { ...draft, cost: "45", active: false })).toEqual({
      cost: 45,
      active: false,
    });
    expect(rewardUpdateOf(STORED, { ...draft, limited: true, quantity: "2" })).toEqual({
      quantityRemaining: 2,
    });
    expect(rewardUpdateOf(STORED, { ...draft, memberIds: [] })).toEqual({ memberIds: [] });
  });

  it("reads a limit back, and clears it when turned off", () => {
    const limited = { ...STORED, quantityRemaining: 3 };
    const draft = rewardDraftOf(limited);
    expect(draft).toMatchObject({ limited: true, quantity: "3" });
    expect(rewardUpdateOf(limited, { ...draft, limited: false })).toEqual({
      quantityRemaining: null,
    });
  });

  // #1344: an approval took one from the limit while the editor was open; an unrelated edit mustn't put it back.
  it("RWD-3: works a change out against the reward as the editor opened it, not as it is now", () => {
    const opened = { ...STORED, quantityRemaining: 3 };
    const now = { ...opened, title: "Film night pick", quantityRemaining: 2 };
    const draft = { ...rewardDraftOf(opened), cost: "45" };
    expect(rewardUpdateOf(opened, draft)).toEqual({ cost: 45 });
    // Against the live reward, what changed elsewhere would go back as it was.
    expect(rewardUpdateOf(now, draft)).toEqual({
      title: "Movie night pick",
      cost: 45,
      quantityRemaining: 3,
    });
  });
});
