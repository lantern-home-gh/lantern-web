// templates.test.ts: planCopies, the arithmetic behind Repeat last week and applying a template: each meal lands on its
// day of the target week whatever day the week starts on.

// A meal already there, or repeated within the copy, is skipped; inactive members are dropped; and a hidden or missing
// slot, or a deleted recipe, is skipped.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { planCopies, type CopySource } from "./templates";

const DINNER = "0190f3a0-0000-7000-8000-0000000000d1";
const HIDDEN = "0190f3a0-0000-7000-8000-0000000000d2";
const SOUP = "0190f3a0-0000-7000-8000-0000000000a1";
const GONE = "0190f3a0-0000-7000-8000-0000000000a2";
const ALEX = "0190f3a0-0000-7000-8000-0000000000b1";
const LEFT = "0190f3a0-0000-7000-8000-0000000000b2";

const meal = (dayOffset: number, extra: Partial<CopySource> = {}): CopySource => ({
  dayOffset,
  slotId: DINNER,
  recipeId: null,
  freeText: `Day ${String(dayOffset)}`,
  notes: null,
  memberIds: [],
  ...extra,
});

const context = (targetStart: string) => ({
  targetStart: Temporal.PlainDate.from(targetStart),
  visibleSlotIds: new Set([DINNER]),
  liveRecipeIds: new Set([SOUP]),
  activeMemberIds: new Set([ALEX]),
});

describe("planCopies", () => {
  it.each([
    ["Sunday", "2031-03-09"],
    ["Monday", "2031-03-10"],
    ["Saturday", "2031-03-15"],
  ])("MEAL-8: puts each meal on its day of a week starting on %s", (_name, start) => {
    const { entries } = planCopies([meal(0), meal(3), meal(6)], [], context(start));
    const first = Temporal.PlainDate.from(start);
    expect(entries.map((entry) => entry.date.toString())).toEqual([
      first.toString(),
      first.add({ days: 3 }).toString(),
      first.add({ days: 6 }).toString(),
    ]);
  });

  it("MEAL-8: skips a meal already in the week, and one repeated within the copy", () => {
    const existing = [
      {
        date: Temporal.PlainDate.from("2031-03-10"),
        slotId: DINNER,
        recipeId: null,
        freeText: "Day 0",
      },
    ];
    const { entries, skipped } = planCopies(
      [meal(0), meal(1), meal(1), meal(1, { freeText: "Something else" })],
      existing,
      context("2031-03-10"),
    );
    expect(entries.map((entry) => entry.freeText)).toEqual(["Day 1", "Something else"]);
    expect(skipped).toBe(2);
    // A second copy of the same week adds nothing.
    const again = planCopies([meal(0), meal(1)], [...existing, ...entries], context("2031-03-10"));
    expect(again).toEqual({ entries: [], skipped: 2 });
  });

  it("MEAL-8: keeps active members and drops the rest", () => {
    const { entries } = planCopies(
      [meal(2, { memberIds: [ALEX, LEFT] })],
      [],
      context("2031-03-10"),
    );
    expect(entries[0]?.memberIds).toEqual([ALEX]);
  });

  it("MEAL-1, MEAL-8: skips a hidden or missing slot and a deleted recipe", () => {
    const { entries, skipped } = planCopies(
      [
        meal(0, { slotId: HIDDEN }),
        meal(1, { recipeId: GONE, freeText: null }),
        meal(2, { recipeId: SOUP, freeText: null, notes: "Big pot" }),
      ],
      [],
      context("2031-03-10"),
    );
    expect(skipped).toBe(2);
    expect(entries).toEqual([
      {
        date: Temporal.PlainDate.from("2031-03-12"),
        slotId: DINNER,
        recipeId: SOUP,
        freeText: null,
        notes: "Big pot",
        memberIds: [],
      },
    ]);
  });
});
