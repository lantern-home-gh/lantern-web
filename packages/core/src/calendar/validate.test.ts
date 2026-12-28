// validate.test.ts: the shape rules refuse what the database's CHECK constraints would, with a code each, and accept
// a well-formed single event, series, and override.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { ValidationFailedError } from "../errors";
import { assertEventShape, assertRrule } from "./validate";
import type { When } from "./types";

const timed: When = {
  allDay: false,
  start: Temporal.Instant.from("2026-03-23T09:00:00Z"),
  end: Temporal.Instant.from("2026-03-23T10:00:00Z"),
  tzid: "Europe/London",
};

/**
 * The code an input is refused with.
 *
 * @param input - The event fields.
 * @param seriesAllDay - The series' kind, for an override; by default the event's own.
 * @returns The code, or `null` when accepted.
 * @throws Error when the refusal isn't a validation failure.
 */
function refusal(
  input: Parameters<typeof assertEventShape>[0],
  seriesAllDay?: boolean,
): string | null {
  try {
    assertEventShape(input, seriesAllDay);
    return null;
  } catch (error) {
    if (error instanceof ValidationFailedError) return error.code ?? "unknown";
    throw error;
  }
}

describe("assertEventShape", () => {
  it("accepts a single event, a series, and an override", () => {
    expect(refusal({ when: timed, rrule: null, recurrenceId: null, exdates: [] })).toBeNull();
    expect(
      refusal({
        when: timed,
        rrule: "FREQ=WEEKLY;BYDAY=MO",
        recurrenceId: null,
        exdates: ["2026-03-30T08:00:00Z"],
      }),
    ).toBeNull();
    expect(
      refusal({ when: timed, rrule: null, recurrenceId: "2026-03-30T08:00:00Z", exdates: [] }),
    ).toBeNull();
  });

  it("refuses ends before starts, unknown zones, overrides with rules, and malformed keys", () => {
    expect(
      refusal({
        when: { ...timed, end: timed.start },
        rrule: null,
        recurrenceId: null,
        exdates: [],
      }),
    ).toBe("end_before_start");
    expect(
      refusal({
        when: {
          allDay: true,
          startDate: Temporal.PlainDate.from("2026-07-10"),
          endDate: Temporal.PlainDate.from("2026-07-10"),
        },
        rrule: null,
        recurrenceId: null,
        exdates: [],
      }),
    ).toBe("end_before_start");
    expect(
      refusal({
        when: { ...timed, tzid: "Mars/Olympus" },
        rrule: null,
        recurrenceId: null,
        exdates: [],
      }),
    ).toBe("invalid_timezone");
    expect(
      refusal({
        when: timed,
        rrule: "FREQ=DAILY",
        recurrenceId: "2026-03-30T08:00:00Z",
        exdates: [],
      }),
    ).toBe("override_with_rrule");
    expect(refusal({ when: timed, rrule: null, recurrenceId: "2026-03-30", exdates: [] })).toBe(
      "invalid_recurrence_id",
    );
    expect(
      refusal({ when: timed, rrule: "FREQ=DAILY", recurrenceId: null, exdates: ["next monday"] }),
    ).toBe("invalid_exdate");
  });

  // An occurrence switched to or from all-day keeps the key its series gives it; checking the key against the
  // override's own kind refused every such switch.
  it("checks an override's original start against its series' kind, not its own", () => {
    const allDay: When = {
      allDay: true,
      startDate: Temporal.PlainDate.from("2026-03-30"),
      endDate: Temporal.PlainDate.from("2026-03-31"),
    };
    const timedKey = { rrule: null, recurrenceId: "2026-03-30T08:00:00Z", exdates: [] };
    const dateKey = { rrule: null, recurrenceId: "2026-03-30", exdates: [] };
    expect(refusal({ when: allDay, ...timedKey }, false)).toBeNull();
    expect(refusal({ when: timed, ...dateKey }, true)).toBeNull();
    expect(refusal({ when: allDay, ...dateKey }, false)).toBe("invalid_recurrence_id");
    expect(refusal({ when: timed, ...timedKey }, true)).toBe("invalid_recurrence_id");
  });
});

describe("assertRrule", () => {
  it("takes the four frequencies and refuses the rest", () => {
    for (const rule of [
      "FREQ=DAILY",
      "FREQ=WEEKLY;BYDAY=MO,WE",
      "FREQ=MONTHLY;BYMONTHDAY=1",
      "FREQ=YEARLY",
    ]) {
      expect(() => {
        assertRrule(rule);
      }).not.toThrow();
    }
    for (const rule of [
      "FREQ=HOURLY",
      "every monday",
      "FREQ=WEEKLY;COUNT=2;UNTIL=20270101T000000Z",
    ]) {
      expect(() => {
        assertRrule(rule);
      }).toThrow(ValidationFailedError);
    }
  });
});
