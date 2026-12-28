// routine-draft.test.ts: a routine's draft: a new one's starting values, the check before saving, a step moved, and
// the draft read from a routine and written back as only what changed.

import type { Routine } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  emptyRoutineDraft,
  moveStep,
  newRoutineBody,
  newStep,
  routineDraftError,
  routineDraftOf,
  routineUpdateOf,
} from "./routine-draft";

describe("emptyRoutineDraft", () => {
  it("CHR-5: starts every day, 7 to 8, with one blank step", () => {
    expect(emptyRoutineDraft("m1")).toMatchObject({
      memberId: "m1",
      windowStart: "07:00",
      windowEnd: "08:00",
      days: [1, 2, 3, 4, 5, 6, 7],
      steps: [{ title: "", emoji: null }],
    });
  });
});

describe("routineDraftError", () => {
  it("asks for whose, a name, a window that ends after it starts, a day, and a step, in that order", () => {
    const draft = emptyRoutineDraft();
    expect(routineDraftError(draft)).toBe("member");
    const mine = { ...draft, memberId: "m1" };
    expect(routineDraftError(mine)).toBe("name");
    const named = { ...mine, name: "Morning" };
    expect(routineDraftError({ ...named, windowEnd: "06:00" })).toBe("window");
    expect(routineDraftError({ ...named, windowStart: "" })).toBe("window");
    expect(routineDraftError({ ...named, days: [] })).toBe("days");
    expect(routineDraftError(named)).toBe("steps");
    expect(
      routineDraftError({ ...named, steps: [{ ...newStep(), title: "Get dressed" }] }),
    ).toBeNull();
  });
});

describe("moveStep", () => {
  it("CHR-5: swaps a step with the one above or below, and stays put at either end", () => {
    const steps = ["a", "b", "c"].map((title) => ({ ...newStep(), title }));
    expect(moveStep(steps, 2, -1).map((step) => step.title)).toEqual(["a", "c", "b"]);
    expect(moveStep(steps, 0, 1).map((step) => step.title)).toEqual(["b", "a", "c"]);
    expect(moveStep(steps, 0, -1)).toBe(steps);
    expect(moveStep(steps, 2, 1)).toBe(steps);
  });
});

describe("routineDraftOf, newRoutineBody, and routineUpdateOf", () => {
  const routine: Routine = {
    id: "0190f3a0-0000-7000-8000-0000000000e1",
    memberId: "0190f3a0-0000-7000-8000-00000000000a",
    name: "Morning",
    windowStart: "06:30",
    windowEnd: "08:30",
    days: [1, 2, 3, 4, 5],
    points: 3,
    active: true,
    steps: [
      { id: "0190f3a0-0000-7000-8000-0000000000e2", title: "Get dressed", emoji: "👕" },
      { id: "0190f3a0-0000-7000-8000-0000000000e3", title: "Brush teeth", emoji: null },
    ],
  };

  it("CHR-5: reads a routine in, and an untouched draft changes nothing", () => {
    expect(routineUpdateOf(routine, routineDraftOf(routine))).toBeNull();
  });

  // The server keeps a step's row by its id, so a day's run still knows it after the list is rewritten (#514).
  it("CHR-5: sends the steps as the whole list when one changes, the stored ones with their ids", () => {
    const draft = routineDraftOf(routine);
    const [dressed, teeth] = draft.steps;
    expect(
      routineUpdateOf(routine, {
        ...draft,
        name: " Mornings ",
        steps: [
          { ...newStep(), title: "Eat breakfast", emoji: "🥣" },
          ...(teeth === undefined ? [] : [teeth]),
          ...(dressed === undefined ? [] : [{ ...dressed, title: "  " }]),
        ],
      }),
    ).toEqual({
      name: "Mornings",
      steps: [
        { title: "Eat breakfast", emoji: "🥣", photoId: null },
        {
          id: "0190f3a0-0000-7000-8000-0000000000e3",
          title: "Brush teeth",
          emoji: null,
          photoId: null,
        },
      ],
    });
  });

  // #1344: someone else changed the steps while the editor was open; changing the window here mustn't rewrite them.
  it("CHR-5: works a change out against the routine as the editor opened it, not as it is now", () => {
    const now: Routine = {
      ...routine,
      steps: [
        ...routine.steps,
        { id: "0190f3a0-0000-7000-8000-0000000000e4", title: "Pack bag", emoji: null },
      ],
    };
    const draft = { ...routineDraftOf(routine), windowEnd: "09:00" };
    expect(routineUpdateOf(routine, draft)).toEqual({ windowEnd: "09:00" });
    // Against the live routine, the step added elsewhere would be dropped.
    expect(routineUpdateOf(now, draft)?.steps?.map((step) => step.title)).toEqual([
      "Get dressed",
      "Brush teeth",
    ]);
  });

  // #1403: routines couldn't be paused in the app, though the Routines list shows "Paused".
  it("CHR-5: pauses and resumes a stored routine", () => {
    const draft = routineDraftOf(routine);
    expect(routineUpdateOf(routine, { ...draft, active: false })).toEqual({ active: false });
    expect(routineUpdateOf({ ...routine, active: false }, draft)).toEqual({ active: true });
  });

  it("CHR-5: writes a new routine with the id it's given, its days in order and its titled steps only", () => {
    const body = newRoutineBody(
      {
        ...emptyRoutineDraft("0190f3a0-0000-7000-8000-00000000000a"),
        name: "Bedtime",
        days: [5, 1],
        steps: [
          { ...newStep(), title: "Bath" },
          { ...newStep(), title: "" },
        ],
      },
      "0190f3a0-0000-7000-8000-0000000000e9",
    );
    expect(body).toMatchObject({
      id: "0190f3a0-0000-7000-8000-0000000000e9",
      name: "Bedtime",
      days: [1, 5],
      steps: [{ title: "Bath", emoji: null }],
    });
  });
});
