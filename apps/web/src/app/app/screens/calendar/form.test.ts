// form.test.ts: the editor's pure parts: defaults, filling from an occurrence (exclusive all-day end shown as the
// last day), validation, the repeat choices and their rules, and the bodies sent to the API.

// An update body leaves out the fields the person didn't change, a rebuilt rule keeps its end, a weekly rule without
// days shows its own day, a changed occurrence opens with its own members, and the weekday toggles follow the start
// date while they hold only its weekday.

import { Temporal, type CalendarEvent, type Occurrence } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  daysFollowedDate,
  droppedRuleParts,
  emptyEventForm,
  eventFormFrom,
  openEventForm,
  repeatFrom,
  rruleOf,
  startDayLeftOut,
  toEventUpdateBody,
  toNewEventBody,
  validateEventForm,
  weekdayOf,
  withRepeat,
  withStartDate,
} from "./form";

const ZONE = "Europe/London";

/**
 * An occurrence to fill the form from.
 *
 * @param when - Its time.
 * @returns The occurrence.
 */
function occurrence(when: Occurrence["when"]): Occurrence {
  return {
    eventId: "e1",
    calendarId: "c1",
    sourceEventId: "e1",
    recurring: false,
    originalStart: "x",
    title: "Piano",
    description: "Bring the book",
    location: "Hall",
    when,
    memberIds: ["m1"],
    color: "coral",
    source: "local",
  };
}

describe("emptyEventForm", () => {
  it("starts at the next full hour for an hour, and rolls the end over midnight", () => {
    const day = Temporal.PlainDate.from("2026-10-16");
    const early = emptyEventForm(day, Temporal.ZonedDateTime.from(`2026-10-16T09:20[${ZONE}]`));
    expect([early.startTime, early.endTime, early.endDate]).toEqual([
      "10:00",
      "11:00",
      "2026-10-16",
    ]);
    const late = emptyEventForm(day, Temporal.ZonedDateTime.from(`2026-10-16T23:10[${ZONE}]`));
    expect([late.startDate, late.startTime, late.endDate, late.endTime]).toEqual([
      "2026-10-16",
      "00:00",
      "2026-10-16",
      "01:00",
    ]);
    expect(early.weekdays).toEqual(["FR"]);
  });
});

describe("eventFormFrom", () => {
  it("shows a timed event's wall-clock times and an all-day event's last day", () => {
    const timed = eventFormFrom(
      occurrence({
        allDay: false,
        start: Temporal.Instant.from("2026-10-16T15:00:00Z"),
        end: Temporal.Instant.from("2026-10-16T15:30:00Z"),
        tzid: ZONE,
      }),
      { rrule: "FREQ=WEEKLY;BYDAY=MO,FR", membersManual: false, memberIds: [] },
      ZONE,
    );
    expect(timed).toMatchObject({
      title: "Piano",
      startDate: "2026-10-16",
      startTime: "16:00",
      endTime: "16:30",
      repeat: "weekly",
      weekdays: ["MO", "FR"],
      memberIds: ["m1"],
      membersManual: false,
    });
    const allDay = eventFormFrom(
      occurrence({
        allDay: true,
        startDate: Temporal.PlainDate.from("2026-07-10"),
        endDate: Temporal.PlainDate.from("2026-07-13"),
      }),
      { rrule: null, membersManual: true, memberIds: ["m2"] },
      ZONE,
    );
    expect(allDay).toMatchObject({
      allDay: true,
      startDate: "2026-07-10",
      endDate: "2026-07-12",
      memberIds: ["m2"],
    });
  });
});

describe("validateEventForm and the bodies", () => {
  const base = emptyEventForm(
    Temporal.PlainDate.from("2026-10-16"),
    Temporal.ZonedDateTime.from(`2026-10-16T09:00[${ZONE}]`),
  );

  it("needs a title, an end after the start, and days for a weekly repeat", () => {
    expect(validateEventForm(base)).toEqual({ title: "title" });
    expect(validateEventForm({ ...base, title: "x", endTime: "09:00" })).toEqual({
      end: "before_start",
    });
    expect(validateEventForm({ ...base, title: "x", allDay: true, endDate: "2026-10-15" })).toEqual(
      {
        end: "before_start",
      },
    );
    expect(validateEventForm({ ...base, title: "x", allDay: true, endDate: "2026-10-16" })).toEqual(
      {},
    );
    expect(validateEventForm({ ...base, title: "x", repeat: "weekly", weekdays: [] })).toEqual({
      weekdays: "weekdays",
    });
    expect(validateEventForm({ ...base, title: "x", startTime: "nope" })).toEqual({
      end: "invalid",
    });
  });

  it("sends instants with the zone, an exclusive all-day end, and members only when assigned by hand", () => {
    expect(toNewEventBody({ ...base, title: " Piano ", location: " Hall " }, ZONE)).toEqual({
      title: "Piano",
      description: null,
      location: "Hall",
      when: {
        allDay: false,
        start: "2026-10-16T08:00:00Z",
        end: "2026-10-16T09:00:00Z",
        tzid: ZONE,
      },
      rrule: null,
    });
    const allDay = toNewEventBody(
      {
        ...base,
        title: "Trip",
        allDay: true,
        endDate: "2026-10-17",
        membersManual: true,
        memberIds: ["m1"],
      },
      ZONE,
    );
    expect(allDay.when).toEqual({ allDay: true, startDate: "2026-10-16", endDate: "2026-10-18" });
    expect(allDay.memberIds).toEqual(["m1"]);
    expect(toEventUpdateBody({ ...base, title: "x" }, ZONE).memberIds).toBeNull();
  });
});

describe("the weekday toggles and the start date", () => {
  // Opened on Tuesday 3 November 2026.
  const tuesday = emptyEventForm(
    Temporal.PlainDate.from("2026-11-03"),
    Temporal.ZonedDateTime.from(`2026-11-03T09:00[${ZONE}]`),
  );

  it("moves a new event's day to a new start, chosen before or after Every week", () => {
    // Starts moved to Thursday left Tuesday pressed: the rule had BYDAY=TU from a Thursday DTSTART, and the event
    // skipped Thursday the 5th to first appear on Tuesday the 10th.
    const thursday = withStartDate(tuesday, "2026-11-05");
    expect(thursday.weekdays).toEqual(["TH"]);
    expect(withRepeat(thursday, "weekly").weekdays).toEqual(["TH"]);
    const weeklyFirst = withStartDate(withRepeat(tuesday, "weekly"), "2026-11-05");
    expect(rruleOf(weeklyFirst)).toBe("FREQ=WEEKLY;BYDAY=TH");
    expect(startDayLeftOut(weeklyFirst)).toBeNull();
    // A date being typed (the input is blank meanwhile) changes nothing about the days.
    expect(withStartDate(tuesday, "").weekdays).toEqual(["TU"]);
  });

  it("leaves days chosen by hand alone, and names a start they leave out", () => {
    const chosen = { ...withRepeat(tuesday, "weekly"), weekdays: ["TU", "FR"] as const };
    const moved = withStartDate(chosen, "2026-11-05");
    expect(moved.weekdays).toEqual(["TU", "FR"]);
    expect(startDayLeftOut(moved)).toBe("TH");
    expect(startDayLeftOut({ ...moved, weekdays: ["TH", "FR"] })).toBeNull();
    // Only a weekly repeat has days to leave the start out of.
    expect(startDayLeftOut({ ...moved, repeat: "daily" })).toBeNull();
  });

  it("presses the start's day when a single event, or another frequency, becomes weekly", () => {
    // A single event opens with no days, so Every week pressed none and Save stopped at "Choose at least one day".
    const single = eventFormFrom(
      occurrence({
        allDay: false,
        start: Temporal.Instant.from("2026-11-03T10:00:00Z"),
        end: Temporal.Instant.from("2026-11-03T11:00:00Z"),
        tzid: ZONE,
      }),
      { rrule: null, membersManual: false, memberIds: [] },
      ZONE,
    );
    expect(single.weekdays).toEqual([]);
    const weekly = withRepeat({ ...single, title: "Dentist" }, "weekly");
    expect(weekly.weekdays).toEqual(["TU"]);
    expect(validateEventForm(weekly)).toEqual({});
    // Days already pressed stay, and other choices touch no days.
    expect(withRepeat({ ...single, weekdays: ["FR"] }, "weekly").weekdays).toEqual(["FR"]);
    expect(withRepeat(single, "daily")).toEqual({ ...single, repeat: "daily" });
  });

  it("tells days that followed a moved date from a repeat changed by hand", () => {
    const sunday = {
      ...withRepeat({ ...tuesday, startDate: "2026-11-08", weekdays: [] }, "weekly"),
      endDate: "2026-11-08",
    };
    expect(sunday.weekdays).toEqual(["SU"]);
    const monday = withStartDate(sunday, "2026-11-09");
    expect(monday.weekdays).toEqual(["MO"]);
    expect(daysFollowedDate(monday, sunday)).toBe(true);
    // Pressed back to the old day, or to another, the days are no longer the move's.
    expect(daysFollowedDate({ ...monday, weekdays: ["SU"] }, sunday)).toBe(false);
    expect(daysFollowedDate({ ...monday, weekdays: ["MO", "TU"] }, sunday)).toBe(false);
    expect(daysFollowedDate({ ...monday, repeat: "daily" }, sunday)).toBe(false);
    expect(weekdayOf("2026-11-09")).toBe("MO");
    expect(weekdayOf("2026-02-30")).toBeNull();
  });
});

describe("repeat rules", () => {
  it("round-trips the simple choices and reads unknown rules by frequency", () => {
    expect(rruleOf({ repeat: "weekly", weekdays: ["FR", "MO"] })).toBe("FREQ=WEEKLY;BYDAY=MO,FR");
    expect(rruleOf({ repeat: "none", weekdays: [] })).toBeNull();
    expect(repeatFrom("FREQ=MONTHLY;INTERVAL=2")).toEqual({ repeat: "monthly", weekdays: [] });
    expect(repeatFrom("FREQ=HOURLY")).toEqual({ repeat: "none", weekdays: [] });
    expect(repeatFrom(rruleOf({ repeat: "yearly", weekdays: [] }))).toEqual({
      repeat: "yearly",
      weekdays: [],
    });
  });
});

describe("the update body against what the editor opened with", () => {
  const timed = occurrence({
    allDay: false,
    start: Temporal.Instant.from("2026-10-16T15:00:00Z"),
    end: Temporal.Instant.from("2026-10-16T15:30:00Z"),
    tzid: ZONE,
  });

  /**
   * The form an existing series opens with, and what the body is measured against.
   *
   * @param rrule - The stored rule.
   * @param members - The row's members.
   * @returns The opened form and the `opened` option.
   */
  function opened(rrule: string, members = { membersManual: false, memberIds: [] as string[] }) {
    const form = eventFormFrom(timed, { rrule, ...members }, ZONE);
    return { form, opened: { form, rrule } };
  }

  it("leaves out everything but the title in a title-only change, at every scope", () => {
    // Sending them back made the server read a change: "following" dropped the later exceptions, and "all" stored
    // the simple rule without the UNTIL a split had given the series.
    const start = opened("FREQ=WEEKLY;BYDAY=MO,FR;UNTIL=20261231T235959Z");
    const edited = { ...start.form, title: "Piano exam" };
    const body = toEventUpdateBody(edited, ZONE, { opened: start.opened });
    expect(body).toEqual({ title: "Piano exam" });
    const all = toEventUpdateBody(edited, ZONE, {
      opened: start.opened,
      seriesWhen: timed.when,
    });
    expect(all).not.toHaveProperty("rrule");
    expect(all).not.toHaveProperty("when");
    expect(all).not.toHaveProperty("memberIds");
  });

  it("leaves out an override's own title when only its location changes", () => {
    // Opened from a changed occurrence, the form holds that occurrence's own text: sent back at "all events", it
    // renamed every occurrence of the series after the one override.
    const override = eventFormFrom(
      { ...timed, title: "Soccer (away)", sourceEventId: "o1", recurring: true },
      { rrule: "FREQ=WEEKLY;BYDAY=TH", membersManual: false, memberIds: [] },
      ZONE,
    );
    const start = { form: override, rrule: "FREQ=WEEKLY;BYDAY=TH" };
    const body = toEventUpdateBody({ ...override, location: " Away ground " }, ZONE, {
      opened: start,
      seriesWhen: timed.when,
    });
    expect(body).toEqual({ location: "Away ground" });
    // Blanked notes go as none, and a text typed back to what it was is no change.
    expect(
      toEventUpdateBody({ ...override, description: " ", title: "Soccer (away) " }, ZONE, {
        opened: start,
      }),
    ).toEqual({ description: null });
  });

  it("shows a weekly rule without days on its own day, so a title change validates and sends no rule", () => {
    // `FREQ=WEEKLY;INTERVAL=2` repeats on its first day's weekday; with no day shown, the form refused to save until
    // one was picked, which then rewrote the rule and cleared the exceptions.
    const rrule = "FREQ=WEEKLY;INTERVAL=2";
    const series = { ...timed, recurring: true, originalStart: "2026-10-16T15:00:00Z" };
    const form = eventFormFrom(series, { rrule, membersManual: false, memberIds: [] }, ZONE);
    expect(form.weekdays).toEqual(["FR"]);
    const edited = { ...form, title: "Piano exam" };
    expect(validateEventForm(edited)).toEqual({});
    expect(toEventUpdateBody(edited, ZONE, { opened: { form, rrule } })).toEqual({
      title: "Piano exam",
    });
    // A moved occurrence still shows the rule's day: its key, not its time, is where the rule put it.
    const moved = eventFormFrom(
      {
        ...series,
        when: {
          allDay: false,
          start: Temporal.Instant.from("2026-10-17T15:00:00Z"),
          end: Temporal.Instant.from("2026-10-17T15:30:00Z"),
          tzid: ZONE,
        },
      },
      { rrule, membersManual: false, memberIds: [] },
      ZONE,
    );
    expect(moved.weekdays).toEqual(["FR"]);
    // An all-day series' key is its date; a key that can't be read shows no day rather than failing.
    const day = occurrence({
      allDay: true,
      startDate: Temporal.PlainDate.from("2026-10-19"),
      endDate: Temporal.PlainDate.from("2026-10-20"),
    });
    const weekly = { rrule: "FREQ=WEEKLY", membersManual: false, memberIds: [] };
    expect(eventFormFrom({ ...day, originalStart: "2026-10-19" }, weekly, ZONE).weekdays).toEqual([
      "MO",
    ]);
    expect(eventFormFrom(day, weekly, ZONE).weekdays).toEqual([]);
  });

  it("opens a changed occurrence with the master's rule and its own members", async () => {
    const rows = new Map([
      ["e1", { rrule: "FREQ=WEEKLY;BYDAY=FR", membersManual: true, memberIds: ["m1"] }],
      ["o1", { rrule: null, membersManual: true, memberIds: ["m2"] }],
    ]);
    const fetched: string[] = [];
    const fetchEvent = (id: string) => {
      fetched.push(id);
      return Promise.resolve({ id, ...rows.get(id) } as unknown as CalendarEvent);
    };
    const override = await openEventForm(
      { ...timed, sourceEventId: "o1", recurring: true },
      fetchEvent,
      ZONE,
    );
    expect(override.master.id).toBe("e1");
    expect(override.form).toMatchObject({
      repeat: "weekly",
      weekdays: ["FR"],
      membersManual: true,
      memberIds: ["m2"],
    });
    fetched.length = 0;
    const plain = await openEventForm({ ...timed, recurring: true }, fetchEvent, ZONE);
    expect(fetched).toEqual(["e1"]);
    expect(plain.form.memberIds).toEqual(["m1"]);
  });

  it("keeps a stored UNTIL, COUNT, or INTERVAL by leaving the rule out while the repeat is untouched", () => {
    for (const rrule of [
      "FREQ=WEEKLY;BYDAY=MO;UNTIL=20261231T235959Z",
      "FREQ=DAILY;COUNT=5",
      "FREQ=WEEKLY;INTERVAL=2;BYDAY=FR",
      "FREQ=MONTHLY;BYDAY=2TU",
    ]) {
      const start = opened(rrule);
      // Weekdays toggled back to what they were, in another order, are no change either.
      const edited = {
        ...start.form,
        location: "Studio",
        weekdays: [...start.form.weekdays].reverse(),
      };
      expect(toEventUpdateBody(edited, ZONE, { opened: start.opened })).not.toHaveProperty("rrule");
    }
  });

  it("sends a changed repeat, keeping how the stored rule ends, and the rest of it while the frequency stays", () => {
    const start = opened("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;UNTIL=20261231T235959Z");
    const days = toEventUpdateBody({ ...start.form, weekdays: ["MO", "WE"] }, ZONE, {
      opened: start.opened,
    });
    expect(days.rrule).toBe("FREQ=WEEKLY;BYDAY=MO,WE;INTERVAL=2;UNTIL=20261231T235959Z");
    const daily = toEventUpdateBody({ ...start.form, repeat: "daily" }, ZONE, {
      opened: start.opened,
    });
    expect(daily.rrule).toBe("FREQ=DAILY;UNTIL=20261231T235959Z");
    expect(rruleOf({ repeat: "monthly", weekdays: [] }, "FREQ=DAILY;COUNT=5")).toBe(
      "FREQ=MONTHLY;COUNT=5",
    );
    const none = toEventUpdateBody({ ...start.form, repeat: "none" }, ZONE, {
      opened: start.opened,
    });
    expect(none.rrule).toBeNull();
  });

  it("names the hidden rule parts a new frequency drops, and none for days or no repeat", () => {
    expect(
      droppedRuleParts("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;UNTIL=20261231", {
        repeat: "daily",
        weekdays: [],
      }),
    ).toEqual(["INTERVAL"]);
    expect(
      droppedRuleParts("FREQ=MONTHLY;BYDAY=2TU;COUNT=3", { repeat: "weekly", weekdays: ["TU"] }),
    ).toEqual(["BYDAY"]);
    expect(
      droppedRuleParts("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", { repeat: "weekly", weekdays: ["TU"] }),
    ).toEqual([]);
    expect(
      droppedRuleParts("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", { repeat: "none", weekdays: [] }),
    ).toEqual([]);
    expect(droppedRuleParts(null, { repeat: "daily", weekdays: [] })).toEqual([]);
  });

  it("sends a changed time, as the series' time for all events, and changed members", () => {
    const start = opened("FREQ=WEEKLY;BYDAY=FR", { membersManual: true, memberIds: ["m2"] });
    // The members of the row it opened from, an override's own, go back only when the picker changed them.
    expect(start.form).toMatchObject({ membersManual: true, memberIds: ["m2"] });
    const later = { ...start.form, startTime: "17:00", endTime: "17:30" };
    expect(toEventUpdateBody(later, ZONE, { opened: start.opened }).when).toEqual({
      allDay: false,
      start: "2026-10-16T16:00:00Z",
      end: "2026-10-16T16:30:00Z",
      tzid: ZONE,
    });
    const series = toEventUpdateBody(later, ZONE, {
      opened: start.opened,
      seriesWhen: {
        allDay: false,
        start: Temporal.Instant.from("2026-10-02T15:00:00Z"),
        end: Temporal.Instant.from("2026-10-02T15:30:00Z"),
        tzid: ZONE,
      },
    });
    expect(series.when).toMatchObject({ start: "2026-10-02T16:00:00Z" });
    const members = toEventUpdateBody({ ...start.form, memberIds: ["m2", "m3"] }, ZONE, {
      opened: start.opened,
    });
    expect(members.memberIds).toEqual(["m2", "m3"]);
    expect(
      toEventUpdateBody({ ...start.form, membersManual: false, memberIds: ["m1"] }, ZONE, {
        opened: start.opened,
      }).memberIds,
    ).toBeNull();
  });

  it("moves a series to the day its weekly days followed, by as many days as the occurrence moved", () => {
    // Moving Friday's occurrence to Saturday at "all events" kept the series on Fridays. The first day moves too, so
    // DTSTART stays on one of the new days, and a fortnightly series keeps the moved occurrence in its fortnight.
    const firstFriday = {
      allDay: false as const,
      start: Temporal.Instant.from("2026-10-02T15:00:00Z"),
      end: Temporal.Instant.from("2026-10-02T15:30:00Z"),
      tzid: ZONE,
    };
    const start = opened("FREQ=WEEKLY;INTERVAL=2;BYDAY=FR");
    const saturday = { ...withStartDate(start.form, "2026-10-17"), endDate: "2026-10-17" };
    expect(saturday.weekdays).toEqual(["SA"]);
    const all = toEventUpdateBody(saturday, ZONE, {
      opened: start.opened,
      seriesWhen: firstFriday,
    });
    expect(all.rrule).toBe("FREQ=WEEKLY;BYDAY=SA;INTERVAL=2");
    expect(all.when).toEqual({
      allDay: false,
      start: "2026-10-03T15:00:00Z",
      end: "2026-10-03T15:30:00Z",
      tzid: ZONE,
    });
    const thursday = { ...withStartDate(start.form, "2026-10-15"), endDate: "2026-10-15" };
    expect(
      toEventUpdateBody(thursday, ZONE, { opened: start.opened, seriesWhen: firstFriday }).when,
    ).toMatchObject({ start: "2026-10-01T15:00:00Z" });
    // Days that didn't follow, as several days don't, leave the series' first day where it was.
    const several = opened("FREQ=WEEKLY;BYDAY=MO,FR");
    const moved = { ...withStartDate(several.form, "2026-10-17"), endDate: "2026-10-17" };
    expect(moved.weekdays).toEqual(["MO", "FR"]);
    const kept = toEventUpdateBody(moved, ZONE, {
      opened: several.opened,
      seriesWhen: firstFriday,
    });
    expect(kept.when).toMatchObject({ start: "2026-10-02T15:00:00Z" });
    expect(kept).not.toHaveProperty("rrule");
  });

  it("sends no rule or calendar for one occurrence, which an override has none of", () => {
    // The server ignores both on a "this" change; the days a moved date carried along are the series' to keep.
    const start = opened("FREQ=WEEKLY;BYDAY=FR");
    const saturday = {
      ...withStartDate(start.form, "2026-10-17"),
      endDate: "2026-10-17",
      calendarId: "c2",
    };
    const one = toEventUpdateBody(saturday, ZONE, { opened: start.opened, occurrenceOnly: true });
    expect(one).toEqual({
      when: {
        allDay: false,
        start: "2026-10-17T15:00:00Z",
        end: "2026-10-17T15:30:00Z",
        tzid: ZONE,
      },
    });
    expect(toEventUpdateBody(saturday, ZONE, { opened: start.opened })).toMatchObject({
      calendarId: "c2",
      rrule: "FREQ=WEEKLY;BYDAY=SA",
    });
  });
});
