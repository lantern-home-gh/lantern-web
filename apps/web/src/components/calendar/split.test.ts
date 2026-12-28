// split.test.ts: the per-member split of a day: one column per member in order, shared events in each of their
// columns, and an everyone column only when some event belongs to no listed member.

import { Temporal, type Occurrence } from "@app/shared";
import { describe, expect, it } from "vitest";
import { splitByMember } from "./split";

/**
 * A timed occurrence with the given members.
 *
 * @param id - The event id and title.
 * @param memberIds - Its members.
 * @returns The occurrence.
 */
function occurrence(id: string, memberIds: string[]): Occurrence {
  return {
    eventId: id,
    calendarId: "cal",
    sourceEventId: id,
    originalStart: "2031-09-10T10:00:00Z",
    title: id,
    description: null,
    location: null,
    when: {
      allDay: false,
      start: Temporal.Instant.from("2031-09-10T10:00:00Z"),
      end: Temporal.Instant.from("2031-09-10T11:00:00Z"),
      tzid: "UTC",
    },
    memberIds,
    color: "coral",
    recurring: false,
    source: "local",
  };
}

describe("splitByMember", () => {
  it("gives each member their events, in member order, and shares an event between its members", () => {
    const columns = splitByMember(
      [occurrence("a", ["jo"]), occurrence("b", ["kit", "jo"]), occurrence("c", ["kit"])],
      ["jo", "kit"],
    );
    expect(columns.map((column) => column.memberId)).toEqual(["jo", "kit"]);
    expect(columns.map((column) => column.occurrences.map((o) => o.title))).toEqual([
      ["a", "b"],
      ["b", "c"],
    ]);
  });

  it("puts events with no listed member in an everyone column, only when there are any", () => {
    const columns = splitByMember(
      [occurrence("a", ["jo"]), occurrence("bins", []), occurrence("gran", ["gran"])],
      ["jo"],
    );
    expect(columns.map((column) => column.memberId)).toEqual(["jo", null]);
    expect(columns[1]?.occurrences.map((o) => o.title)).toEqual(["bins", "gran"]);
    expect(splitByMember([occurrence("a", ["jo"])], ["jo", "kit"]).map((c) => c.memberId)).toEqual([
      "jo",
      "kit",
    ]);
  });

  it("gives an empty member an empty column", () => {
    expect(splitByMember([], ["jo"])).toEqual([{ memberId: "jo", occurrences: [] }]);
  });
});
