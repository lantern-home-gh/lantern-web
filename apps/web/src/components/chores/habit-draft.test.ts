// habit-draft.test.ts: a habit's draft: a new one's values, a stored one read in, the check before saving, and the
// bodies each save sends, a change carrying only what changed.

import type { Habit } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  emptyHabitDraft,
  habitDraftError,
  habitDraftOf,
  habitUpdateOf,
  newHabitBody,
} from "./habit-draft";

const MAYA = "019a0000-de30-7000-8001-000000000003";
const ID = "019a0000-de30-7000-801a-000000000001";

const STORED: Habit = {
  id: ID,
  memberId: MAYA,
  title: "Read 20 minutes",
  emoji: "📚",
  target: 5,
  period: "week",
  points: 1,
  active: true,
  todayCount: 0,
  progress: { count: 0, target: 5, met: false },
  streak: { current: 0, longest: 0 },
  recent: [],
};

describe("the draft", () => {
  it("starts a habit once a day, for no stars, and makes its body", () => {
    const draft = { ...emptyHabitDraft(MAYA), title: " Stretch ", emoji: "🧘" };
    expect(habitDraftError(draft)).toBeNull();
    expect(newHabitBody(draft, ID)).toEqual({
      id: ID,
      memberId: MAYA,
      title: "Stretch",
      emoji: "🧘",
      target: 1,
      period: "day",
      points: 0,
    });
  });

  it("needs whose it is, a title, and a target from 1 to 100", () => {
    expect(habitDraftError(emptyHabitDraft())).toBe("member");
    expect(habitDraftError(emptyHabitDraft(MAYA))).toBe("title");
    for (const target of ["0", "", "2.5", "101"]) {
      expect(habitDraftError({ ...emptyHabitDraft(MAYA), title: "x", target }), target).toBe(
        "target",
      );
    }
  });
});

describe("habitUpdateOf", () => {
  it("sends nothing for a habit left alone, and only what changed otherwise", () => {
    const draft = habitDraftOf(STORED);
    expect(habitUpdateOf(STORED, draft)).toBeNull();
    expect(habitUpdateOf(STORED, { ...draft, target: "4", active: false })).toEqual({
      target: 4,
      active: false,
    });
    expect(habitUpdateOf(STORED, { ...draft, period: "day", points: 2 })).toEqual({
      period: "day",
      points: 2,
    });
  });

  // #1344: the habit was paused elsewhere while its editor was open; renaming it here mustn't start it again.
  it("RWD-6: works a change out against the habit as the editor opened it, not as it is now", () => {
    const now: Habit = { ...STORED, target: 3, active: false };
    const draft = { ...habitDraftOf(STORED), title: "Read 30 minutes" };
    expect(habitUpdateOf(STORED, draft)).toEqual({ title: "Read 30 minutes" });
    // Against the live habit, what changed elsewhere would go back as it was.
    expect(habitUpdateOf(now, draft)).toEqual({
      title: "Read 30 minutes",
      target: 5,
      active: true,
    });
  });
});
