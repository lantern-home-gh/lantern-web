// budget-plan.test.ts: the demo's budget: shares that add up, nothing dated after today, and a repeat whose copies
// carry the ids the worker would give them, so it never adds them again.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { repeatCopyId } from "../budget/repeats";
import { demoBudget } from "./budget-plan";
import { demoId } from "./plan";

const ALEX = demoId(1, 1);
const SAM = demoId(1, 2);

describe("demoBudget", () => {
  it("BUD-6: splits add up and nothing is after today", () => {
    const today = Temporal.PlainDate.from("2031-03-10");
    const budget = demoBudget(today, ALEX, SAM);
    expect(budget.entries.length).toBeGreaterThan(10);
    for (const entry of budget.entries) {
      expect(entry.shares.reduce((sum, share) => sum + share.amount, 0n)).toBe(entry.amount);
      expect(Temporal.PlainDate.compare(entry.date, today)).toBeLessThanOrEqual(0);
    }
    expect(budget.entries.some((entry) => entry.shares.length === 2)).toBe(true);
    // Every id is its own.
    const ids = budget.entries.flatMap((entry) => [
      entry.id,
      ...entry.shares.map((share) => share.id),
    ]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("BUD-3: gives the repeat's copies the worker's ids, and its next month after today's copy", () => {
    const [repeat] = demoBudget(Temporal.PlainDate.from("2031-03-10"), ALEX, SAM).repeats;
    if (repeat === undefined) throw new Error("No repeat");
    const copies = demoBudget(Temporal.PlainDate.from("2031-03-10"), ALEX, SAM).entries.filter(
      (entry) => entry.repeatId === repeat.id,
    );
    expect(copies.map((copy) => copy.id)).toEqual([
      repeatCopyId(repeat.id, Temporal.PlainYearMonth.from("2031-02")),
      repeatCopyId(repeat.id, Temporal.PlainYearMonth.from("2031-03")),
    ]);
    expect(repeat.nextMonth.toString()).toBe("2031-04");
    // Before this month's day, its copy waits for the worker.
    const early = demoBudget(Temporal.PlainDate.from("2031-03-02"), ALEX, SAM);
    expect(early.repeats[0]?.nextMonth.toString()).toBe("2031-03");
    expect(early.entries.filter((entry) => entry.repeatId === repeat.id)).toHaveLength(1);
  });
});
