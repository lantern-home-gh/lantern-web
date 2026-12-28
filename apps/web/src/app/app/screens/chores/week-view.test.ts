// week-view.test.ts: the Chores screen's week: the view from the address, the household's week, and the rows the
// day reads lay out.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { parseChoresView, weekOf, weekRows, type WeekDayRead } from "./week-view";

const ALEX = "0190a000-0000-7000-8000-000000000001";
const BEA = "0190a000-0000-7000-8000-000000000002";

/**
 * An occurrence as the week lays it out.
 *
 * @param title - Its title, for telling them apart.
 * @param doneBy - The member who did it, or null while it's open.
 * @returns The occurrence.
 */
function chore(title: string, doneBy: string | null = null) {
  return {
    title,
    completion:
      doneBy === null
        ? null
        : {
            memberId: doneBy,
            status: "done" as const,
            completedAt: Temporal.Instant.from("2031-03-12T08:00:00Z"),
          },
  };
}

type Chore = ReturnType<typeof chore>;

describe("CHR-3: the Chores screen's week", () => {
  it("reads the view from the address, the default for anything else", () => {
    expect(parseChoresView("week")).toBe("week");
    expect(parseChoresView(null)).toBe("day");
    expect(parseChoresView("month")).toBe("day");
    // A display that opens Chores on the week still shows the day when the address names it.
    expect(parseChoresView(null, "week")).toBe("week");
    expect(parseChoresView("day", "week")).toBe("day");
  });

  it("gives the household's week holding a day, from its first day", () => {
    // 2031-03-12 is a Wednesday.
    const day = Temporal.PlainDate.from("2031-03-12");
    expect(weekOf(day, 1).map(String)).toEqual([
      "2031-03-10",
      "2031-03-11",
      "2031-03-12",
      "2031-03-13",
      "2031-03-14",
      "2031-03-15",
      "2031-03-16",
    ]);
    expect(weekOf(day, 0)[0]?.toString()).toBe("2031-03-09");
    expect(weekOf(day, 6)[6]?.toString()).toBe("2031-03-14");
  });

  it("puts each member's chores under each day, a rotating chore under whoever the day's read named", () => {
    const monday: WeekDayRead<Chore> = {
      columns: [
        { memberId: ALEX, occurrences: [chore("Bins")] },
        { memberId: BEA, occurrences: [] },
      ],
      anyone: [],
    };
    const tuesday: WeekDayRead<Chore> = {
      columns: [
        { memberId: ALEX, occurrences: [] },
        { memberId: BEA, occurrences: [chore("Bins")] },
      ],
      anyone: [],
    };
    const rows = weekRows([monday, tuesday, undefined], () => true);
    expect(rows.map((row) => row.memberId)).toEqual([ALEX, BEA]);
    expect(rows[0]?.days.map((day) => day?.map((item) => item.title))).toEqual([
      ["Bins"],
      [],
      undefined,
    ]);
    expect(rows[1]?.days.map((day) => day?.map((item) => item.title))).toEqual([
      [],
      ["Bins"],
      undefined,
    ]);
  });

  it("counts an anyone's chore someone did under them, and keeps anyone's row while a day has some left", () => {
    const day: WeekDayRead<Chore> = {
      columns: [{ memberId: ALEX, occurrences: [] }],
      anyone: [chore("Feed the cats", ALEX), chore("Water the plants")],
    };
    const rows = weekRows([day], () => true);
    expect(rows.map((row) => row.memberId)).toEqual([ALEX, null]);
    expect(rows[0]?.days[0]?.map((item) => item.title)).toEqual(["Feed the cats"]);
    expect(rows[1]?.days[0]?.map((item) => item.title)).toEqual(["Water the plants"]);
    // Every anyone's chore done: no row of its own.
    const allDone = weekRows([{ ...day, anyone: [chore("Feed the cats", ALEX)] }], () => true);
    expect(allDone.map((row) => row.memberId)).toEqual([ALEX]);
  });

  it("leaves out the members a display or the header's chips hide", () => {
    const day: WeekDayRead<Chore> = {
      columns: [
        { memberId: ALEX, occurrences: [chore("Bins")] },
        { memberId: BEA, occurrences: [chore("Bed")] },
      ],
      anyone: [],
    };
    expect(weekRows([day], (id) => id === BEA).map((row) => row.memberId)).toEqual([BEA]);
  });

  it("keeps a member who does chores on only some of the week's days, empty on the others", () => {
    const before: WeekDayRead<Chore> = { columns: [], anyone: [] };
    const after: WeekDayRead<Chore> = {
      columns: [{ memberId: BEA, occurrences: [chore("Bed")] }],
      anyone: [],
    };
    const rows = weekRows([before, after], () => true);
    expect(rows[0]?.days.map((day) => day?.length)).toEqual([0, 1]);
  });
});
