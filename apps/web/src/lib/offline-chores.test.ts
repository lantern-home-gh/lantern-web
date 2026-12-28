// offline-chores.test.ts: the day of chores with its waiting writes folded in: completions in the right column with
// their points, approvals and skips without, undos, the server's state left alone where it already says who did it, and steps.

// And the day itself: never the day before's standing in for today, offline past midnight (#1341).

import { Temporal, type ChoreDay, type ChoreOccurrenceView } from "@app/shared";
import { describe, expect, it } from "vitest";
import { applyPendingChoreWrites, applyPendingRoutineWrites, heldChoreDay } from "./offline-chores";
import type { PendingWrite } from "./offline-writes";
import {
  CHORE_WRITES,
  ROUTINE_WRITES,
  type ChoreWriteVariables,
  type RoutineStepVariables,
} from "./offline-writes-chores";

const MAYA = "0190f3a0-0000-7000-8000-00000000000a";
const LEO = "0190f3a0-0000-7000-8000-00000000000b";
const SAM = "0190f3a0-0000-7000-8000-00000000000c";
const BED = "0190f3a0-0000-7000-8000-0000000000c1";
const CATS = "0190f3a0-0000-7000-8000-0000000000c2";
const TODAY = "2031-03-12";
const MADE_AT = "2031-03-12T07:42:00Z";

/**
 * An open occurrence of today's.
 *
 * @param choreId - Its chore.
 * @param key - Its key.
 * @param extra - Anything else about it.
 * @returns The occurrence.
 */
function occurrence(
  choreId: string,
  key: string,
  extra: Partial<ChoreOccurrenceView> = {},
): ChoreOccurrenceView {
  return {
    choreId,
    key,
    title: "Chore",
    emoji: null,
    date: Temporal.PlainDate.from(TODAY),
    time: null,
    points: 2,
    requiresApproval: false,
    overdue: false,
    completion: null,
    ...extra,
  };
}

/**
 * Maya's and Leo's beds to make, and anyone's cats to feed at 7:30.
 *
 * @param bed - Anything else about Maya's bed.
 * @param cats - Anything else about the cats.
 * @returns The day.
 */
function day(
  bed: Partial<ChoreOccurrenceView> = {},
  cats: Partial<ChoreOccurrenceView> = {},
): ChoreDay {
  return {
    date: Temporal.PlainDate.from(TODAY),
    columns: [
      { memberId: MAYA, occurrences: [occurrence(BED, TODAY, bed)], routines: [] },
      { memberId: LEO, occurrences: [occurrence(BED, TODAY)], routines: [] },
    ],
    anyone: [occurrence(CATS, `${TODAY}T07:30`, { time: "07:30", points: 1, ...cats })],
    balances: { [MAYA]: 10, [LEO]: 4 },
    goals: {},
  };
}

/**
 * A waiting write.
 *
 * @param verb - Complete, undo, or skip.
 * @param choreId - The chore.
 * @param key - The occurrence's key.
 * @param memberId - Who did it.
 * @returns The write as the queue lists it.
 */
function write(
  verb: "complete" | "undo" | "skip",
  choreId: string,
  key: string,
  memberId?: string,
): PendingWrite<ChoreWriteVariables> {
  return {
    key: CHORE_WRITES[verb],
    variables: { choreId, key, body: memberId === undefined ? {} : { memberId }, madeAt: MADE_AT },
  };
}

describe("applyPendingChoreWrites", () => {
  it("CHR-3: shows a waiting completion done in the column it names, with its points", () => {
    const shown = applyPendingChoreWrites(day(), [write("complete", BED, TODAY, MAYA)]);
    expect(shown.columns[0]?.occurrences[0]).toMatchObject({
      pending: true,
      completion: { memberId: MAYA, status: "done", completedAt: Temporal.Instant.from(MADE_AT) },
    });
    expect(shown.columns[1]?.occurrences[0]?.completion).toBeNull();
    expect(shown.balances).toEqual({ [MAYA]: 12, [LEO]: 4 });
  });

  it("CHR-3: shows anyone's chore done by whoever the write names, earning them its points", () => {
    const shown = applyPendingChoreWrites(day(), [write("complete", CATS, `${TODAY}T07:30`, LEO)]);
    expect(shown.anyone[0]?.completion?.memberId).toBe(LEO);
    expect(shown.balances[LEO]).toBe(5);
  });

  // An adult's skip (#2033): settled at once, in the column's name or, for anyone's, the skipper's, with no points.
  it("CHR-3: shows a waiting skip skipped, earning nothing, and an undo takes it back", () => {
    const shown = applyPendingChoreWrites(day(), [
      write("skip", BED, TODAY, MAYA),
      write("skip", CATS, `${TODAY}T07:30`, SAM),
    ]);
    expect(shown.columns[0]?.occurrences[0]).toMatchObject({
      pending: true,
      completion: { memberId: MAYA, status: "skipped" },
    });
    expect(shown.anyone[0]?.completion).toMatchObject({ memberId: SAM, status: "skipped" });
    expect(shown.balances).toEqual({ [MAYA]: 10, [LEO]: 4 });
    const undone = applyPendingChoreWrites(day(), [
      write("skip", BED, TODAY, MAYA),
      write("undo", BED, TODAY, MAYA),
    ]);
    expect(undone.columns[0]?.occurrences[0]?.completion).toBeNull();
    expect(undone.balances[MAYA]).toBe(10);
  });

  it("RWD-1: a chore that needs approval waits for it, earning nothing yet", () => {
    const shown = applyPendingChoreWrites(day({ requiresApproval: true }), [
      write("complete", BED, TODAY, MAYA),
    ]);
    expect(shown.columns[0]?.occurrences[0]?.completion?.status).toBe("pending_approval");
    expect(shown.balances[MAYA]).toBe(10);
  });

  it("CHR-3: an undo waiting takes the completion and its points back, and done then undone nets nothing", () => {
    const done = {
      memberId: MAYA,
      status: "done" as const,
      completedAt: Temporal.Instant.from(MADE_AT),
    };
    const undone = applyPendingChoreWrites(day({ completion: done }), [
      write("undo", BED, TODAY, MAYA),
    ]);
    expect(undone.columns[0]?.occurrences[0]).toMatchObject({ completion: null, pending: true });
    expect(undone.balances[MAYA]).toBe(8);

    const both = applyPendingChoreWrites(day(), [
      write("complete", BED, TODAY, MAYA),
      write("undo", BED, TODAY, MAYA),
    ]);
    expect(both.columns[0]?.occurrences[0]?.completion).toBeNull();
    expect(both.balances[MAYA]).toBe(10);
  });

  // A replay that meets anyone's chore done by someone else is refused (`already_done`); until the queue gives up,
  // the overlay must not show it as the waiting writer's, or credit them its points.
  it("CHR-3: leaves an occurrence the server shows done as the server has it", () => {
    const sams = {
      memberId: SAM,
      status: "done" as const,
      completedAt: Temporal.Instant.from(MADE_AT),
    };
    const shown = applyPendingChoreWrites(day({}, { completion: sams }), [
      write("complete", CATS, `${TODAY}T07:30`, LEO),
    ]);
    expect(shown.anyone[0]?.completion?.memberId).toBe(SAM);
    expect(shown.anyone[0]?.pending).toBeUndefined();
    expect(shown.balances[LEO]).toBe(4);
  });

  it("changes nothing for an occurrence that isn't on the day", () => {
    const shown = applyPendingChoreWrites(day(), [write("complete", BED, "2031-03-11", MAYA)]);
    expect(shown.columns[0]?.occurrences[0]?.completion).toBeNull();
    expect(shown.balances[MAYA]).toBe(10);
  });
  // A day the offline cache saved before goals (#728) comes back without them, and must read as no one's (#787).
  it("reads a cached day without goals as having none", () => {
    const { goals, ...saved } = day();
    expect(goals).toEqual({});
    expect(applyPendingChoreWrites(saved, []).goals).toEqual({});
  });
});

describe("applyPendingRoutineWrites", () => {
  const MORNING = "0190f3a0-0000-7000-8000-0000000000e1";
  const DRESSED = "0190f3a0-0000-7000-8000-0000000000e2";
  const TEETH = "0190f3a0-0000-7000-8000-0000000000e3";
  /**
   * The day with Maya's morning routine, its run as given.
   *
   * @param done - The steps done.
   * @returns The day as the chore overlay leaves it.
   */
  const withRoutine = (done: readonly string[] = []) => {
    const base = applyPendingChoreWrites(day(), []);
    return {
      ...base,
      columns: base.columns.map((column) =>
        column.memberId === MAYA
          ? {
              ...column,
              routines: [
                {
                  routineId: MORNING,
                  name: "Morning",
                  windowStart: "06:30",
                  windowEnd: "08:30",
                  points: 3,
                  steps: [
                    { id: DRESSED, title: "Get dressed", emoji: "👕" },
                    { id: TEETH, title: "Brush teeth", emoji: "🦷" },
                  ],
                  completedStepIds: [...done],
                  completedAt: done.length === 2 ? Temporal.Instant.from(MADE_AT) : null,
                },
              ],
            }
          : column,
      ),
    };
  };
  const step = (
    stepId: string,
    done: boolean,
    date = TODAY,
  ): PendingWrite<RoutineStepVariables> => ({
    key: ROUTINE_WRITES.step,
    variables: { routineId: MORNING, date, stepId, done, madeAt: MADE_AT },
  });
  const routineOf = (shown: ReturnType<typeof applyPendingRoutineWrites>) =>
    shown.columns.find((column) => column.memberId === MAYA)?.routines[0];

  it("CHR-5: shows a waiting step done, in the routine's order, and the last one completes it with its points", () => {
    const one = applyPendingRoutineWrites(withRoutine(), [step(TEETH, true)]);
    expect(routineOf(one)).toMatchObject({
      completedStepIds: [TEETH],
      completedAt: null,
      pending: true,
    });
    const both = applyPendingRoutineWrites(withRoutine(), [step(TEETH, true), step(DRESSED, true)]);
    expect(routineOf(both)?.completedStepIds).toEqual([DRESSED, TEETH]);
    expect(routineOf(both)?.completedAt).not.toBeNull();
    expect(both.balances[MAYA]).toBe(13);
  });

  it("CHR-5: a step undone after it was complete takes the completion and its points back", () => {
    const undone = applyPendingRoutineWrites(withRoutine([DRESSED, TEETH]), [step(TEETH, false)]);
    expect(routineOf(undone)).toMatchObject({ completedStepIds: [DRESSED], completedAt: null });
    expect(undone.balances[MAYA]).toBe(7);
  });

  it("changes nothing for another day's step", () => {
    const shown = applyPendingRoutineWrites(withRoutine(), [step(TEETH, true, "2031-03-11")]);
    expect(routineOf(shown)?.completedStepIds).toEqual([]);
    expect(routineOf(shown)?.pending).toBeUndefined();
  });
});

describe("heldChoreDay", () => {
  const tomorrow = Temporal.PlainDate.from(TODAY).add({ days: 1 });

  // keepPreviousData kept the day before on screen offline past midnight, and a check on it completed yesterday's
  // occurrence, which the server accepts since it refuses only days to come (#1341).
  it("DSP-8: offline past midnight, the day before never stands in, so no check can target it", () => {
    const held = heldChoreDay({ data: day(), isPending: false, isFetching: false }, tomorrow, true);
    expect(held).toEqual({ data: undefined, isPending: false, unavailableOffline: true });
  });

  it("DSP-8: online, the day before reads as loading while the day loads", () => {
    const held = heldChoreDay({ data: day(), isPending: false, isFetching: true }, tomorrow, false);
    expect(held).toEqual({ data: undefined, isPending: true, unavailableOffline: false });
  });

  it("DSP-8: the day asked for shows offline, from the cache", () => {
    const today = day();
    const held = heldChoreDay(
      { data: today, isPending: false, isFetching: false },
      Temporal.PlainDate.from(TODAY),
      true,
    );
    expect(held.data).toBe(today);
  });
});
