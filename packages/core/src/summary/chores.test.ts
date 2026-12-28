// chores.test.ts: the widgets' chore counts match Home's card: a member's own chores, plus anyone's they did or that
// wait for approval, never anyone's still open, skipped, or done by someone else.

import {
  SUMMARY_LIMITS,
  Temporal,
  type ChoreCompletion,
  type ChoreOccurrenceView,
} from "@app/shared";
import { describe, expect, it } from "vitest";
import { memberChores } from "./chores";

const MAYA = "0190f3a0-0000-7000-8000-00000000000a";
const LEO = "0190f3a0-0000-7000-8000-00000000000b";

/**
 * An occurrence of today's.
 *
 * @param title - Its chore's name, as its id and title.
 * @param completion - Who settled it and how; none for one still open.
 * @returns The occurrence.
 */
function occurrence(
  title: string,
  completion: Pick<ChoreCompletion, "memberId" | "status"> | null = null,
): ChoreOccurrenceView {
  return {
    choreId: title,
    key: "2031-03-12",
    title,
    emoji: null,
    date: Temporal.PlainDate.from("2031-03-12"),
    time: null,
    points: 1,
    requiresApproval: false,
    overdue: false,
    completion:
      completion === null
        ? null
        : { ...completion, completedAt: Temporal.Instant.from("2031-03-12T07:42:00Z") },
  };
}

describe("memberChores (APP-7)", () => {
  // The widget once counted only the member's own column, so Maya feeding the cats filled her ring on Home, not there.
  it("counts anyone's chores the member did, or that wait for approval, as Home's card does", () => {
    const chores = memberChores(
      {
        columns: [
          {
            memberId: MAYA,
            occurrences: [
              occurrence("bed", { memberId: MAYA, status: "done" }),
              occurrence("teeth"),
            ],
            routines: [],
          },
          { memberId: LEO, occurrences: [occurrence("bins")], routines: [] },
        ],
        anyone: [
          occurrence("cats", { memberId: MAYA, status: "done" }),
          occurrence("fish", { memberId: MAYA, status: "pending_approval" }),
          occurrence("plants", { memberId: LEO, status: "done" }),
          occurrence("post", { memberId: MAYA, status: "skipped" }),
          occurrence("dishes"),
        ],
      },
      MAYA,
    );
    expect([chores.due, chores.done]).toEqual([4, 3]);
    expect(chores.next.map((entry) => entry.title)).toEqual(["teeth"]);
  });

  it("gives nothing to a login without a member or a member without a column", () => {
    const day = {
      columns: [{ memberId: LEO, occurrences: [occurrence("bins")], routines: [] }],
      anyone: [occurrence("cats", { memberId: MAYA, status: "done" })],
    };
    expect(memberChores(day, null)).toEqual({ due: 0, done: 0, next: [] });
    expect(memberChores(day, MAYA)).toEqual({ due: 0, done: 0, next: [] });
  });

  it("lists only the first few still to do", () => {
    const open = Array.from({ length: SUMMARY_LIMITS.chores + 2 }, (_, index) =>
      occurrence(`chore ${String(index)}`),
    );
    const chores = memberChores(
      { columns: [{ memberId: LEO, occurrences: open, routines: [] }], anyone: [] },
      LEO,
    );
    expect(chores.due).toBe(open.length);
    expect(chores.next).toHaveLength(SUMMARY_LIMITS.chores);
  });
});
