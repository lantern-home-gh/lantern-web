// ledger-words.test.ts: the Points page's reasons, through the real English messages: habits, routines, and rewards by
// name rather than only by kind (#1403), chores and to-dos as before, and the kind for anything deleted since.

import { Temporal, type PointEntry } from "@app/shared";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../../../../messages/en.json";
import { entryReason, type LedgerNames } from "./ledger-words";

const t = createTranslator({ locale: "en", messages: en, namespace: "app.chores.points" });

const NAMES: LedgerNames = {
  chores: [{ id: "chore-1", title: "Bins out" }],
  habits: [{ id: "habit-1", title: "Read" }],
  routines: [{ id: "routine-1", name: "Morning" }],
  redemptions: [{ id: "request-1", reward: { title: "Movie night pick" } }],
};

/**
 * An entry for the test.
 *
 * @param fields - What differs from a plain credit.
 * @returns The entry.
 */
function entry(fields: Partial<PointEntry>): PointEntry {
  return {
    id: "0190f3a0-0000-7000-8000-000000000001",
    memberId: "0190f3a0-0000-7000-8000-00000000000a",
    delta: 1,
    reason: "chore",
    refType: null,
    refId: null,
    note: null,
    createdAt: Temporal.Instant.from("2031-03-12T08:00:00Z"),
    ...fields,
  };
}

/**
 * An entry's reason, in English.
 *
 * @param fields - The entry's fields.
 * @param names - The records to name it by.
 * @returns The words.
 */
function reason(fields: Partial<PointEntry>, names = NAMES): string {
  return entryReason(entry(fields), names, (key, values) => t(key, values));
}

describe("entryReason", () => {
  it("RWD-2: names a habit, a routine, and a reward by their own names", () => {
    expect(reason({ reason: "habit", refType: "habit_log", refId: "habit-1/2031-03-12" })).toBe(
      "Read",
    );
    expect(
      reason({ reason: "routine", refType: "routine_run", refId: "routine-1/2031-03-12" }),
    ).toBe("Morning");
    expect(
      reason({ reason: "redemption", delta: -40, refType: "redemption", refId: "request-1" }),
    ).toBe("Movie night pick");
  });

  it("RWD-2: names an undo by what it took back", () => {
    expect(
      reason({ reason: "reversal", delta: -1, refType: "habit_log", refId: "habit-1/2031-03-12" }),
    ).toBe("Undone: Read");
    expect(
      reason({
        reason: "reversal",
        delta: -1,
        refType: "chore_occurrence",
        refId: "chore-1/2031-03-12",
      }),
    ).toBe("Undone: Bins out");
  });

  it("RWD-2: falls back to the kind for a record deleted since", () => {
    const none: LedgerNames = { chores: [], habits: [], routines: [], redemptions: [] };
    expect(
      reason({ reason: "habit", refType: "habit_log", refId: "habit-1/2031-03-12" }, none),
    ).toBe("A habit");
    expect(
      reason({ reason: "routine", refType: "routine_run", refId: "routine-1/2031-03-12" }, none),
    ).toBe("A routine");
    expect(reason({ reason: "redemption", refType: "redemption", refId: "request-1" }, none)).toBe(
      "A reward",
    );
    expect(
      reason({ reason: "chore", refType: "chore_occurrence", refId: "chore-1/2031-03-12" }, none),
    ).toBe("A chore");
  });

  it("RWD-2: keeps a to-do's text, and a bonus's or penalty's note", () => {
    expect(reason({ reason: "todo", refType: "todo", refId: "item-1", note: "Call Gran" })).toBe(
      "Call Gran",
    );
    expect(reason({ reason: "bonus", delta: 5, note: "Helped out" })).toBe("Bonus: Helped out");
    expect(reason({ reason: "penalty", delta: -2, note: "Late" })).toBe("Penalty: Late");
  });
});
