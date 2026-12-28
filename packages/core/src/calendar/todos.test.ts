// todos.test.ts: dated to-dos as occurrences.

// An untimed one all-day on its day, a timed one at its wall-clock time in the household's zone (a time in the spring
// gap moving on by the gap), a timed one outside the range left out, and the fields the client reads (the list, its
// people, the list's colour).

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { todoOccurrences, type TodoOccurrenceItem } from "./todos";

const ZONE = "Europe/London";
const RANGE = {
  start: Temporal.Instant.from("2031-03-29T00:00:00Z"),
  end: Temporal.Instant.from("2031-04-01T00:00:00Z"),
};

const item = (
  text: string,
  dueDate: string,
  dueTime: string | null = null,
  assigneeIds: readonly string[] = [],
): TodoOccurrenceItem => ({
  id: `id-${text}`,
  text,
  dueDate: Temporal.PlainDate.from(dueDate),
  dueTime,
  assigneeIds,
  list: { id: "list-1", color: "mint" },
});

describe("todoOccurrences", () => {
  it("LST-8: puts an untimed to-do on its day, all-day, keyed by the date", () => {
    const [gutters] = todoOccurrences([item("Gutters", "2031-03-29")], "cal", RANGE, ZONE);
    expect(gutters).toMatchObject({
      eventId: "id-Gutters",
      calendarId: "cal",
      originalStart: "2031-03-29",
      title: "Gutters",
      color: "mint",
      memberIds: [],
      source: "todo",
      todo: { listId: "list-1" },
    });
    expect(gutters?.when).toEqual({
      allDay: true,
      startDate: Temporal.PlainDate.from("2031-03-29"),
      endDate: Temporal.PlainDate.from("2031-03-30"),
    });
  });

  // 30 March 2031 is the change to summer time in London: 01:00 to 02:00 doesn't exist that day.
  it("LST-8: places a timed to-do at its wall-clock time, a time in the spring gap moving on by the gap", () => {
    const [bins, gap] = todoOccurrences(
      [item("Bins", "2031-03-31", "09:00", ["kit", "sam"]), item("Gap", "2031-03-30", "01:30")],
      "cal",
      RANGE,
      ZONE,
    );
    expect(bins?.when).toEqual({
      allDay: false,
      start: Temporal.Instant.from("2031-03-31T08:00:00Z"),
      end: Temporal.Instant.from("2031-03-31T08:30:00Z"),
      tzid: ZONE,
    });
    // A to-do for two people is one occurrence with both as its members (LST-8).
    expect(bins?.memberIds).toEqual(["kit", "sam"]);
    expect(bins?.originalStart).toBe("2031-03-31T08:00:00Z");
    // 01:30 GMT doesn't happen; it reads as 02:30 BST, the same instant as 01:30Z.
    expect(gap?.when.allDay === false && gap.when.start.toString()).toBe("2031-03-30T01:30:00Z");
  });

  // A 30-minute block from 23:45 would cross midnight, and the views would put it on the next day too.
  it("LST-8: ends a late to-do's block at its day's midnight", () => {
    const [late] = todoOccurrences([item("Late", "2031-03-31", "23:45")], "cal", RANGE, ZONE);
    expect(late?.when).toMatchObject({
      start: Temporal.Instant.from("2031-03-31T22:45:00Z"),
      end: Temporal.Instant.from("2031-03-31T23:00:00Z"),
    });
  });

  it("LST-8: leaves out a timed to-do outside the range", () => {
    // 23:45 BST on the 31st is 22:45Z, inside; 00:15 BST on 1 April is 23:15Z on the 31st, also inside; 01:15 BST on
    // 1 April is 00:15Z, after the range's end.
    const titles = todoOccurrences(
      [
        item("Late", "2031-03-31", "23:45"),
        item("Midnight", "2031-04-01", "00:15"),
        item("After", "2031-04-01", "01:15"),
      ],
      "cal",
      RANGE,
      ZONE,
    ).map((o) => o.title);
    expect(titles).toEqual(["Late", "Midnight"]);
  });
});
