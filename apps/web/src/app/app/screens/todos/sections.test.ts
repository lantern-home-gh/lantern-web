// sections.test.ts: the To-dos page's due headings: which heading a to-do falls under around midnight and at the
// week's end, today's past times under Overdue, empty headings left out, the order within one, and each one's chip.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { dueSections, sectionChip } from "./sections";

const todo = (text: string, dueDate: string | null, dueTime: string | null = null) => ({
  text,
  dueDate: dueDate === null ? null : Temporal.PlainDate.from(dueDate),
  dueTime,
  checked: false,
});
const WORDS = {
  yesterday: "Yesterday",
  today: "Today",
  tomorrow: "Tomorrow",
  overdue: (when: string) => `Overdue: ${when}`,
};

/**
 * The headings as `kind:date [texts]`, for comparing.
 *
 * @param items - The to-dos.
 * @param now - The wall clock now.
 * @returns One line per heading.
 */
function headings(items: ReturnType<typeof todo>[], now: string): string[] {
  return dueSections(items, Temporal.PlainDateTime.from(now)).map(
    (section) =>
      `${section.kind}${section.date === null ? "" : `:${section.date.toString()}`} ${section.items.map((item) => item.text).join(",")}`,
  );
}

describe("dueSections", () => {
  // Friday 24 October 2031: the week runs to Thursday 30, and Friday 31 is Later.
  it("LST-8: groups to-dos under Overdue, Today, Tomorrow, the next five days, Later, and No date", () => {
    const items = [
      todo("Gutters", null),
      todo("Passports", "2031-10-31"),
      todo("Garage", "2031-10-30"),
      todo("Lawn", "2031-10-25"),
      todo("Vet", "2031-10-24", "18:30"),
      todo("Plumber", "2031-10-23"),
      todo("Library", "2031-10-24"),
    ];
    expect(headings(items, "2031-10-24T12:00")).toEqual([
      "overdue Plumber",
      "today:2031-10-24 Library,Vet",
      "tomorrow:2031-10-25 Lawn",
      "day:2031-10-30 Garage",
      "later Passports",
      "none Gutters",
    ]);
  });

  // A minute either side of midnight moves today's untimed to-do from Today to Overdue, and tomorrow's to Today.
  it("LST-8: moves the headings on at midnight, and today's past times to Overdue", () => {
    const items = [
      todo("Library", "2031-10-24"),
      todo("Lawn", "2031-10-25"),
      todo("Vet", "2031-10-24", "18:30"),
    ];
    expect(headings(items, "2031-10-24T23:59")).toEqual([
      "overdue Vet",
      "today:2031-10-24 Library",
      "tomorrow:2031-10-25 Lawn",
    ]);
    expect(headings(items, "2031-10-25T00:00")).toEqual([
      "overdue Library,Vet",
      "today:2031-10-25 Lawn",
    ]);
  });
});

describe("sectionChip", () => {
  const today = Temporal.PlainDate.from("2031-10-24");
  const chip = (item: ReturnType<typeof todo>, kind: Parameters<typeof sectionChip>[1]) =>
    sectionChip(item, kind, today, "en-GB", "h24", WORDS);

  it("LST-8: shows only the time under a day's heading, the day under Later, and Overdue once past", () => {
    expect(chip(todo("Vet", "2031-10-24", "18:30"), "today")).toEqual({
      text: "18:30",
      overdue: false,
    });
    expect(chip(todo("Library", "2031-10-24"), "today")).toBeNull();
    expect(chip(todo("Passports", "2031-11-05"), "later")).toEqual({
      text: "5 Nov",
      overdue: false,
    });
    expect(chip(todo("Plumber", "2031-10-23"), "overdue")).toEqual({
      text: "Overdue: Yesterday",
      overdue: true,
    });
    expect(chip(todo("Gutters", null), "none")).toBeNull();
  });
});
