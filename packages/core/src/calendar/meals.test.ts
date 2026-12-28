// meals.test.ts: a planned meal becomes one all-day occurrence on its day, in its slot's colour, with its members and
// the slot's kind and name for the client to word, and with nothing behind it to edit.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { mealOccurrences } from "./meals";

describe("mealOccurrences", () => {
  it("MEAL-5: gives each meal an all-day occurrence on its day", () => {
    const [tacos, soup] = mealOccurrences(
      [
        {
          id: "m1",
          date: Temporal.PlainDate.from("2031-03-12"),
          title: "Tacos",
          memberIds: ["kit"],
          slot: { kind: "dinner", name: null, color: "tangerine" },
        },
        {
          id: "m2",
          date: Temporal.PlainDate.from("2031-03-13"),
          title: "Leek soup",
          memberIds: [],
          slot: { kind: "other", name: "Packed lunch", color: "mint" },
        },
      ],
      "meals",
    );
    // Temporal values have no own fields for toEqual to compare, so the days are compared as text.
    expect({ ...tacos, when: undefined }).toEqual({
      eventId: "m1",
      calendarId: "meals",
      sourceEventId: "m1",
      originalStart: "2031-03-12",
      recurring: false,
      title: "Tacos",
      description: null,
      location: null,
      when: undefined,
      memberIds: ["kit"],
      color: "tangerine",
      source: "meal",
      meal: { slotKind: "dinner", slotName: null },
    });
    expect(
      tacos?.when.allDay && [tacos.when.startDate.toString(), tacos.when.endDate.toString()],
    ).toEqual(["2031-03-12", "2031-03-13"]);
    expect(soup).toMatchObject({
      color: "mint",
      meal: { slotKind: "other", slotName: "Packed lunch" },
    });
  });
});
