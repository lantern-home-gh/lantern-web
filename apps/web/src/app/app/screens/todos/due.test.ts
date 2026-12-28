// due.test.ts: a to-do's due day: overdue around midnight and with times, the due order with undated to-dos last and
// ties kept in board order, and the words for a day.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { byDue, dueText, isOverdue } from "./due";

const day = (text: string) => Temporal.PlainDate.from(text);
const todo = (dueDate: string | null, dueTime: string | null = null, checked = false) => ({
  dueDate: dueDate === null ? null : day(dueDate),
  dueTime,
  checked,
});
const WORDS = { yesterday: "Yesterday", today: "Today", tomorrow: "Tomorrow" };

describe("isOverdue", () => {
  it("LST-8: marks a past day, and today's past time, but not today without a time", () => {
    const evening = Temporal.PlainDateTime.from("2031-10-24T23:59");
    expect(isOverdue(todo("2031-10-23"), evening)).toBe(true);
    expect(isOverdue(todo("2031-10-24"), evening)).toBe(false);
    expect(isOverdue(todo("2031-10-24", "18:30"), evening)).toBe(true);
    expect(
      isOverdue(todo("2031-10-24", "18:30"), Temporal.PlainDateTime.from("2031-10-24T18:30")),
    ).toBe(false);
    expect(isOverdue(todo("2031-10-25"), evening)).toBe(false);
  });

  // Just after midnight, yesterday's untimed to-do has become overdue.
  it("LST-8: turns yesterday's to-do overdue at midnight, and never a checked or undated one", () => {
    const midnight = Temporal.PlainDateTime.from("2031-10-25T00:00");
    expect(isOverdue(todo("2031-10-24"), midnight)).toBe(true);
    expect(isOverdue(todo("2031-10-24", null, true), midnight)).toBe(false);
    expect(isOverdue(todo(null), midnight)).toBe(false);
  });
});

describe("byDue", () => {
  it("LST-8: sorts by day and time, untimed first in a day, undated last, ties in board order", () => {
    const items = [
      { id: "undated-1", ...todo(null) },
      { id: "fri-18", ...todo("2031-10-24", "18:00") },
      { id: "sat", ...todo("2031-10-25") },
      { id: "fri", ...todo("2031-10-24") },
      { id: "undated-2", ...todo(null) },
      { id: "fri-09", ...todo("2031-10-24", "09:00") },
    ];
    expect(byDue(items).map((item) => item.id)).toEqual([
      "fri",
      "fri-09",
      "fri-18",
      "sat",
      "undated-1",
      "undated-2",
    ]);
  });
});

describe("dueText", () => {
  const today = day("2031-10-24");
  it("LST-8: words the near days, weekdays within the week, and dates further out", () => {
    const text = (dueDate: string, dueTime: string | null = null) =>
      dueText(todo(dueDate, dueTime), today, "en-GB", "h24", WORDS);
    expect(text("2031-10-23")).toBe("Yesterday");
    expect(text("2031-10-24", "18:30")).toBe("Today 18:30");
    expect(text("2031-10-25")).toBe("Tomorrow");
    expect(text("2031-10-28")).toBe("Tue");
    expect(text("2031-11-05")).toBe("5 Nov");
    expect(text("2032-01-05")).toBe("5 Jan 2032");
    expect(dueText(todo(null), today, "en-GB", "h24", WORDS)).toBeNull();
  });
});
