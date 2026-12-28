// anyone-done.test.ts: anyone's chore, once done, shows under whoever did it; open, skipped, or done by someone
// without a column, it stays with anyone's, which still counts them all.

import { describe, expect, it } from "vitest";
import type { ChoreCompletion, ChoreOccurrenceView } from "../api/chores";
import { Temporal } from "../temporal";
import { placeAnyoneDone } from "./anyone-done";

const MAYA = "0190f3a0-0000-7000-8000-00000000000a";
const LEO = "0190f3a0-0000-7000-8000-00000000000b";
const GONE = "0190f3a0-0000-7000-8000-00000000000f";

/**
 * An occurrence of today's.
 *
 * @param choreId - Its chore's name, as its id.
 * @param completion - Who did it and how; none for one still open.
 * @returns The occurrence.
 */
function occurrence(
  choreId: string,
  completion: Pick<ChoreCompletion, "memberId" | "status"> | null = null,
): ChoreOccurrenceView {
  return {
    choreId,
    key: "2031-03-12",
    title: choreId,
    emoji: null,
    date: Temporal.PlainDate.from("2031-03-12"),
    time: null,
    points: 2,
    requiresApproval: false,
    overdue: false,
    completion:
      completion === null
        ? null
        : { ...completion, completedAt: Temporal.Instant.from("2031-03-12T07:42:00Z") },
  };
}

const columns = [
  { memberId: MAYA, occurrences: [occurrence("bed")] },
  { memberId: LEO, occurrences: [] },
];

describe("placeAnyoneDone (#1188)", () => {
  it("moves anyone's chore under whoever did it, after their own, and counts it there", () => {
    const placed = placeAnyoneDone(columns, [
      occurrence("cats", { memberId: LEO, status: "done" }),
      occurrence("fish"),
    ]);
    expect(placed.columns[1]?.occurrences.map((entry) => entry.choreId)).toEqual(["cats"]);
    expect(placed.columns[0]).toBe(columns[0]);
    expect(placed.anyone.map((entry) => entry.choreId)).toEqual(["fish"]);
    expect([placed.anyoneDone, placed.anyoneTotal]).toEqual([1, 2]);
  });

  // Waiting for an adult's approval, it was still done by them; skipped, nobody did it.
  it("moves one waiting for approval, and leaves a skipped one with anyone's", () => {
    const placed = placeAnyoneDone(columns, [
      occurrence("cats", { memberId: MAYA, status: "pending_approval" }),
      occurrence("fish", { memberId: LEO, status: "skipped" }),
    ]);
    expect(placed.columns[0]?.occurrences.map((entry) => entry.choreId)).toEqual(["bed", "cats"]);
    expect(placed.anyone.map((entry) => entry.choreId)).toEqual(["fish"]);
    expect([placed.anyoneDone, placed.anyoneTotal]).toEqual([2, 2]);
  });

  it("leaves one done by a member without a column with anyone's", () => {
    const placed = placeAnyoneDone(columns, [
      occurrence("cats", { memberId: GONE, status: "done" }),
    ]);
    expect(placed.anyone.map((entry) => entry.choreId)).toEqual(["cats"]);
    expect(placed.columns).toEqual(columns);
  });

  it("changes nothing on a day without anyone's chores", () => {
    const placed = placeAnyoneDone(columns, []);
    expect(placed.columns).toEqual(columns);
    expect([placed.anyone.length, placed.anyoneDone, placed.anyoneTotal]).toEqual([0, 0, 0]);
  });
});
