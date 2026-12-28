// scope-choices.test.ts: the scope question's choices and notes for an edit to a repeating event.

// Each case is a change the demo walk-through saw saved at a scope that ignored it without a word.

import { Temporal, type Occurrence } from "@app/shared";
import { describe, expect, it } from "vitest";
import { eventFormFrom, withRepeat, withStartDate, type EventForm } from "./form";
import { editScopes } from "./scope-choices";

const ZONE = "America/New_York";

/**
 * The form a weekly series opens with from an occurrence at 19:00 on Sunday 8 November 2026.
 *
 * @param rrule - The series' rule.
 * @returns The form.
 */
function opened(rrule: string): EventForm {
  const occurrence: Occurrence = {
    eventId: "e1",
    calendarId: "c1",
    sourceEventId: "e1",
    recurring: true,
    originalStart: "2026-11-09T00:00:00Z",
    title: "Trash and recycling out",
    description: null,
    location: null,
    when: {
      allDay: false,
      start: Temporal.Instant.from("2026-11-09T00:00:00Z"),
      end: Temporal.Instant.from("2026-11-09T00:15:00Z"),
      tzid: ZONE,
    },
    memberIds: [],
    color: "coral",
    source: "local",
  };
  return eventFormFrom(occurrence, { rrule, membersManual: false, memberIds: [] }, ZONE);
}

/**
 * The form moved to another day, its end with it, as the editor's Starts field moves it.
 *
 * @param form - The form.
 * @param date - The new day.
 * @returns The moved form.
 */
function movedTo(form: EventForm, date: string): EventForm {
  return { ...withStartDate(form, date), endDate: date };
}

describe("editScopes", () => {
  it("offers every scope, without notes, for a change that each can take", () => {
    const sunday = opened("FREQ=WEEKLY;BYDAY=SU");
    expect(sunday.startDate).toBe("2026-11-08");
    expect(editScopes({ ...sunday, title: "Bins out", startTime: "20:00" }, sunday)).toEqual({
      choices: ["this", "following", "all"],
      notes: {},
    });
  });

  it("leaves out this event only for a repeat or calendar changed by hand", () => {
    // Piano lesson made daily and saved at the preselected "This event only" changed nothing: an override has no rule.
    const sunday = opened("FREQ=WEEKLY;BYDAY=SU");
    const daily = withRepeat(sunday, "daily");
    expect(editScopes(daily, sunday).choices).toEqual(["following", "all"]);
    expect(editScopes({ ...sunday, weekdays: ["SU", "WE"] }, sunday).choices).toEqual([
      "following",
      "all",
    ]);
    expect(editScopes({ ...sunday, calendarId: "c2" }, sunday).choices).toEqual([
      "following",
      "all",
    ]);
  });

  it("moves a one-day weekly series with its days, or this event alone with the others kept", () => {
    // Trash moved from Sunday to Monday at "All events" stayed on Sundays; the days now follow the date, and every
    // scope does what it says.
    const sunday = opened("FREQ=WEEKLY;BYDAY=SU");
    const monday = movedTo(sunday, "2026-11-09");
    expect(monday.weekdays).toEqual(["MO"]);
    expect(editScopes(monday, sunday)).toEqual({
      choices: ["this", "following", "all"],
      notes: { this: "keepsRepeat" },
    });
    // Pressed back to Sunday, the series keeps its days: "all" can't move a date, and "following" would start on a day
    // its rule skips.
    expect(editScopes({ ...monday, weekdays: ["SU"] }, sunday)).toEqual({
      choices: ["this", "following", "all"],
      notes: { following: "skipsStart", all: "keepsDay" },
    });
  });

  it("notes a moved date that several days, or another frequency, don't carry", () => {
    const twoDays = opened("FREQ=WEEKLY;BYDAY=SU,WE");
    const monday = movedTo(twoDays, "2026-11-09");
    expect(monday.weekdays).toEqual(["SU", "WE"]);
    expect(editScopes(monday, twoDays).notes).toEqual({ following: "skipsStart", all: "keepsDay" });
    // A day among the series' own starts "following" there.
    expect(editScopes(movedTo(twoDays, "2026-11-11"), twoDays).notes).toEqual({ all: "keepsDay" });
    const monthly = opened("FREQ=MONTHLY");
    expect(editScopes(movedTo(monthly, "2026-11-09"), monthly)).toEqual({
      choices: ["this", "following", "all"],
      notes: { all: "keepsDay" },
    });
    // Days changed by hand with the date carry the series to them at "all".
    const pressed = { ...monday, weekdays: ["MO", "WE"] as const };
    expect(editScopes(pressed, twoDays)).toEqual({ choices: ["following", "all"], notes: {} });
  });
});
