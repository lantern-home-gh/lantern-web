// schedule.test.ts: the chore engine: every kind of schedule, several times a day, rotation across skipped and expired
// times and its restart, what's owed under each missed policy, occurrence keys, and the household's midnight.

import { SCHEDULE_KINDS, Temporal, scheduleOfKind, scheduleToRule } from "@app/shared";
import { describe, expect, it } from "vitest";
import { ValidationFailedError } from "../errors";
import {
  ROLLOVER_DAYS,
  assigneesFor,
  householdDate,
  occurrenceKey,
  occurrencesBetween,
  owedOccurrences,
  parseChoreRule,
  parseOccurrenceKey,
  scheduledDays,
  type ChoreOccurrence,
  type ChoreSchedule,
} from "./schedule";

const day = (text: string) => Temporal.PlainDate.from(text);
const time = (text: string) => Temporal.PlainTime.from(text);

/**
 * A schedule.
 *
 * @param rrule - Its rule, or null for once.
 * @param startsOn - Its first day; 2031-03-03 is a Monday.
 * @param dueTimes - Its times of day.
 * @returns The schedule.
 */
const schedule = (
  rrule: string | null,
  startsOn = "2031-03-03",
  dueTimes: readonly string[] = [],
): ChoreSchedule => ({ rrule, startsOn: day(startsOn), dueTimes: dueTimes.map(time) });

/**
 * The days a schedule falls on in a range, as text.
 *
 * @param of - The schedule.
 * @param from - The first day read.
 * @param to - The last day read.
 * @returns The days.
 */
const days = (of: ChoreSchedule, from: string, to: string) =>
  scheduledDays(of, day(from), day(to)).map((date) => date.toString());

const at = (date: string, clock: string | null = null): ChoreOccurrence => ({
  date: day(date),
  time: clock === null ? null : time(clock),
});

describe("scheduledDays", () => {
  it("CHR-1: falls once on a chore done once, and only inside the range", () => {
    expect(days(schedule(null, "2031-03-05"), "2031-03-01", "2031-03-31")).toEqual(["2031-03-05"]);
    expect(days(schedule(null, "2031-03-05"), "2031-03-06", "2031-03-31")).toEqual([]);
  });

  it("CHR-1: falls daily, and every few days counted from the start", () => {
    expect(days(schedule("FREQ=DAILY"), "2031-03-01", "2031-03-06")).toEqual([
      "2031-03-03",
      "2031-03-04",
      "2031-03-05",
      "2031-03-06",
    ]);
    expect(days(schedule("FREQ=DAILY;INTERVAL=3"), "2031-03-05", "2031-03-12")).toEqual([
      "2031-03-06",
      "2031-03-09",
      "2031-03-12",
    ]);
  });

  it("CHR-1: falls on weekdays, and on chosen weekdays from a mid-week start", () => {
    expect(days(schedule("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"), "2031-03-03", "2031-03-10")).toEqual([
      "2031-03-03",
      "2031-03-04",
      "2031-03-05",
      "2031-03-06",
      "2031-03-07",
      "2031-03-10",
    ]);
    // Starting on a Wednesday, the week's Tuesday has passed: Thursday is the first.
    expect(
      days(schedule("FREQ=WEEKLY;BYDAY=TH,TU", "2031-03-05"), "2031-03-01", "2031-03-13"),
    ).toEqual(["2031-03-06", "2031-03-11", "2031-03-13"]);
  });

  // A read a year on must land on the right fortnight without walking every week since.
  it("CHR-1: falls every other week, keeping its fortnight in a read far ahead", () => {
    const fortnightly = schedule("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU");
    expect(days(fortnightly, "2031-03-01", "2031-03-31")).toEqual(["2031-03-04", "2031-03-18"]);
    expect(days(fortnightly, "2032-06-01", "2032-06-30")).toEqual(["2032-06-08", "2032-06-22"]);
  });

  it("CHR-1: falls monthly by date, skipping months without it, or on the last day", () => {
    expect(
      days(schedule("FREQ=MONTHLY;BYMONTHDAY=31", "2031-01-31"), "2031-01-01", "2031-05-31"),
    ).toEqual(["2031-01-31", "2031-03-31", "2031-05-31"]);
    expect(
      days(schedule("FREQ=MONTHLY;BYMONTHDAY=-1", "2031-01-01"), "2031-01-01", "2031-04-30"),
    ).toEqual(["2031-01-31", "2031-02-28", "2031-03-31", "2031-04-30"]);
    // Without a day named, the start's own.
    expect(days(schedule("FREQ=MONTHLY", "2031-01-15"), "2031-01-01", "2031-03-31")).toEqual([
      "2031-01-15",
      "2031-02-15",
      "2031-03-15",
    ]);
  });

  it("CHR-1: falls monthly on the nth weekday, and on the last", () => {
    expect(
      days(schedule("FREQ=MONTHLY;BYDAY=2TU", "2031-01-01"), "2031-01-01", "2031-04-30"),
    ).toEqual(["2031-01-14", "2031-02-11", "2031-03-11", "2031-04-08"]);
    expect(
      days(schedule("FREQ=MONTHLY;BYDAY=-1FR", "2031-01-01"), "2031-01-01", "2031-04-30"),
    ).toEqual(["2031-01-31", "2031-02-28", "2031-03-28", "2031-04-25"]);
  });

  it("CHR-1: stops after its last day", () => {
    expect(days(schedule("FREQ=DAILY;UNTIL=20310305"), "2031-03-01", "2031-03-31")).toEqual([
      "2031-03-03",
      "2031-03-04",
      "2031-03-05",
    ]);
  });
});

describe("occurrencesBetween", () => {
  // Feeding the cats morning and evening: each time is its own occurrence (#535).
  it("CHR-1: gives each due time its own occurrence, by day and then by time", () => {
    const cats = schedule("FREQ=DAILY", "2031-03-03", ["18:00", "07:30"].sort());
    expect(
      occurrencesBetween(cats, day("2031-03-03"), day("2031-03-04")).map(occurrenceKey),
    ).toEqual(["2031-03-03T07:30", "2031-03-03T18:00", "2031-03-04T07:30", "2031-03-04T18:00"]);
    expect(
      occurrencesBetween(schedule("FREQ=DAILY"), day("2031-03-03"), day("2031-03-03")).map(
        occurrenceKey,
      ),
    ).toEqual(["2031-03-03"]);
  });
});

describe("parseChoreRule", () => {
  it("CHR-1: refuses anything outside the editor's subset", () => {
    for (const rule of [
      "FREQ=YEARLY",
      "FREQ=DAILY;COUNT=3",
      "FREQ=DAILY;BYHOUR=7",
      "FREQ=DAILY;BYDAY=MO",
      "FREQ=WEEKLY;BYDAY=2TU",
      "FREQ=MONTHLY;BYDAY=5MO",
      "FREQ=MONTHLY;BYDAY=1MO,3MO",
      "FREQ=MONTHLY;BYMONTHDAY=0",
      "FREQ=MONTHLY;BYMONTHDAY=1;BYDAY=1MO",
      "FREQ=DAILY;INTERVAL=0",
      "FREQ=DAILY;UNTIL=20310230",
      "FREQ=DAILY;FREQ=WEEKLY",
      "FREQ",
    ]) {
      expect(() => parseChoreRule(rule), rule).toThrow(ValidationFailedError);
    }
    expect(parseChoreRule("freq=weekly;interval=2;byday=tu")).toEqual({
      freq: "WEEKLY",
      interval: 2,
      weekdays: [2],
      until: null,
    });
  });
});

describe("assigneesFor", () => {
  const turns = (rotationStartedOn = "2031-03-03") => ({
    rotation: "round_robin" as const,
    assigneeIds: ["leo", "maya", "sam"],
    rotationStartedOn: day(rotationStartedOn),
  });

  // The count depends on the schedule alone: a time skipped or expired still takes its turn.
  it("CHR-1: takes turns by occurrence, counting every time whether done, skipped, or expired", () => {
    const daily = schedule("FREQ=DAILY");
    expect(
      ["2031-03-03", "2031-03-04", "2031-03-05", "2031-03-06"].map(
        (date) => assigneesFor(daily, turns(), at(date))[0],
      ),
    ).toEqual(["leo", "maya", "sam", "leo"]);
  });

  it("CHR-1: takes turns across a day's times, by day and then by time", () => {
    const cats = schedule("FREQ=DAILY", "2031-03-03", ["07:30", "18:00"]);
    expect(
      [at("2031-03-03", "07:30"), at("2031-03-03", "18:00"), at("2031-03-04", "07:30")].map(
        (occurrence) => assigneesFor(cats, turns(), occurrence)[0],
      ),
    ).toEqual(["leo", "maya", "sam"]);
  });

  // Every read enumerated each occurrence since the rotation began, so reads slowed each year (#1348); the count is now
  // kept from the last day asked. In year five, asked in no particular order, it must equal the full enumeration.
  it("CHR-1: counts turns in year five as enumerating every occurrence would, whatever order days are read in", () => {
    const rules: [string | null, string[]][] = [
      ["FREQ=DAILY", ["07:30", "18:00"]],
      ["FREQ=DAILY;INTERVAL=3", []],
      ["FREQ=WEEKLY;BYDAY=MO,WE,FR", ["19:00"]],
      ["FREQ=MONTHLY;BYDAY=2TU", []],
      ["FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", []],
    ];
    const rotation = { ...turns("2031-04-10"), assigneeIds: ["a", "b", "c", "d", "e"] };
    const probes = [
      "2036-02-11",
      "2036-02-03",
      "2036-03-29",
      "2031-04-10",
      "2034-07-01",
      "2036-02-12",
    ];
    for (const [rrule, times] of rules) {
      const chore = schedule(rrule ?? "", "2031-03-03", times);
      for (const probe of probes) {
        for (const occurrence of occurrencesBetween(
          chore,
          day(probe),
          day(probe).add({ days: 9 }),
        )) {
          const enumerated = occurrencesBetween(
            chore,
            rotation.rotationStartedOn,
            occurrence.date,
          ).filter(
            (other) =>
              Temporal.PlainDate.compare(other.date, occurrence.date) < 0 ||
              (other.time !== null &&
                occurrence.time !== null &&
                Temporal.PlainTime.compare(other.time, occurrence.time) < 0),
          ).length;
          expect(assigneesFor(chore, rotation, occurrence)).toEqual([
            rotation.assigneeIds[enumerated % rotation.assigneeIds.length],
          ]);
        }
      }
    }
  });

  it("CHR-1: restarts the rotation from a change to the assignees", () => {
    expect(assigneesFor(schedule("FREQ=DAILY"), turns("2031-03-05"), at("2031-03-05"))).toEqual([
      "leo",
    ]);
  });

  // A missed Tuesday rolled over to Thursday is still Maya's, though Thursday's own is Leo's.
  it("CHR-1: keeps a rolled-over occurrence with its original assignee", () => {
    const daily = schedule("FREQ=DAILY");
    expect(assigneesFor(daily, turns(), at("2031-03-04"))).toEqual(["maya"]);
    expect(assigneesFor(daily, turns(), at("2031-03-06"))).toEqual(["leo"]);
  });

  it("CHR-1: gives every assignee their own without rotation, and anyone's without assignees", () => {
    const daily = schedule("FREQ=DAILY");
    expect(assigneesFor(daily, { ...turns(), rotation: "none" }, at("2031-03-04"))).toEqual([
      "leo",
      "maya",
      "sam",
    ]);
    expect(assigneesFor(daily, { ...turns(), assigneeIds: [] }, at("2031-03-04"))).toEqual([]);
  });
});

describe("owedOccurrences", () => {
  const daily = schedule("FREQ=DAILY", "2031-03-01");
  const done = new Set(["2031-03-08"]);
  const settled = (occurrence: ChoreOccurrence) => done.has(occurrenceKey(occurrence));

  it("CHR-4: owes a rolling-over chore's unsettled days before today, and nothing for one that expires", () => {
    expect(
      owedOccurrences(daily, "rollover", day("2031-03-10"), settled).map(occurrenceKey),
    ).toEqual([
      "2031-03-01",
      "2031-03-02",
      "2031-03-03",
      "2031-03-04",
      "2031-03-05",
      "2031-03-06",
      "2031-03-07",
      "2031-03-09",
    ]);
    expect(owedOccurrences(daily, "expire", day("2031-03-10"), settled)).toEqual([]);
  });

  it("CHR-4: lets go of times missed before the window, or before the rotation's restart", () => {
    const owed = owedOccurrences(daily, "rollover", day("2031-04-30"), () => false);
    expect(owed).toHaveLength(ROLLOVER_DAYS);
    expect(owed[0]?.date.toString()).toBe("2031-04-16");
    expect(
      owedOccurrences(daily, "rollover", day("2031-03-10"), settled, day("2031-03-07")).map(
        occurrenceKey,
      ),
    ).toEqual(["2031-03-07", "2031-03-09"]);
  });

  it("CHR-4: owes each unsettled time of a chore due several times a day", () => {
    const pills = schedule("FREQ=DAILY", "2031-03-09", ["08:00", "20:00"]);
    const taken = new Set(["2031-03-09T08:00"]);
    expect(
      owedOccurrences(pills, "rollover", day("2031-03-10"), (occurrence) =>
        taken.has(occurrenceKey(occurrence)),
      ).map(occurrenceKey),
    ).toEqual(["2031-03-09T20:00"]);
  });
});

describe("occurrence keys", () => {
  it("round-trip a day, or a day and a time, and refuse anything else", () => {
    for (const key of ["2031-03-12", "2031-03-12T07:30"]) {
      const occurrence = parseOccurrenceKey(key);
      expect(occurrence === null ? null : occurrenceKey(occurrence)).toBe(key);
    }
    for (const key of ["2031-02-30", "2031-03-12T25:00", "2031-03-12T07:30:00", "today"]) {
      expect(parseOccurrenceKey(key), key).toBeNull();
    }
  });
});

describe("householdDate", () => {
  // CHR acceptance: midnight is the household's, not the server's or UTC's.
  it("CHR-2: cuts the day at the household's midnight, whichever side of UTC it is", () => {
    expect(
      householdDate(
        Temporal.Instant.from("2031-03-13T06:30:00Z"),
        "America/Los_Angeles",
      ).toString(),
    ).toBe("2031-03-12");
    expect(
      householdDate(
        Temporal.Instant.from("2031-03-13T07:30:00Z"),
        "America/Los_Angeles",
      ).toString(),
    ).toBe("2031-03-13");
    expect(
      householdDate(Temporal.Instant.from("2031-03-12T11:30:00Z"), "Pacific/Auckland").toString(),
    ).toBe("2031-03-13");
  });
});

// The editor's picker writes rules in @app/shared (#547); every kind it offers must be one the engine reads.
describe("the editor's rules", () => {
  it("CHR-1: reads every rule the picker writes", () => {
    const start = Temporal.PlainDate.from("2031-03-31");
    for (const kind of SCHEDULE_KINDS) {
      const rule = scheduleToRule(scheduleOfKind(kind, start, { kind: "daily", every: 2 }));
      if (rule !== null) expect(() => parseChoreRule(rule), rule).not.toThrow();
    }
    expect(() =>
      parseChoreRule(scheduleToRule({ kind: "weekly", every: 99, days: [1, 7] }) ?? ""),
    ).not.toThrow();
  });
});
