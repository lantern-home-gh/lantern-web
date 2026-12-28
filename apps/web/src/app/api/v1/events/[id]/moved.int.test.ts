// moved.int.test.ts: a moved occurrence read through a range that holds only one end of the move.

// Rows are found by their own stored span, and an override's span is its moved time, so a range can hold a master
// without its override or an override without its master. A range holding only the original slot must not show the
// occurrence there again, and one holding only the moved time, outside the master's span, must still name the series,
// so the calendar's delete is scoped and leaves the rest of the series alone (#1334).

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { createEvent, getDb } from "@app/core";
import { Temporal, occurrencesResponseSchema, type CalendarEvent } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as LIST } from "../route";
import { DELETE, PATCH } from "./route";
import { call, seedCalendar, type EventSeed } from "../test-support";

vi.mock("@/server/principal", () => import("../test-support"));

const db = getDb();
let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * A timed `when` in London.
 *
 * @param start - The start, ISO.
 * @param end - The end, ISO.
 * @returns The decoded time.
 */
function london(start: string, end: string) {
  return {
    allDay: false as const,
    start: Temporal.Instant.from(start),
    end: Temporal.Instant.from(end),
    tzid: "Europe/London",
  };
}

/**
 * An all-day `when`.
 *
 * @param startDate - The first day, ISO.
 * @param endDate - The day after the last, ISO.
 * @returns The decoded time.
 */
function days(startDate: string, endDate: string) {
  return {
    allDay: true as const,
    startDate: Temporal.PlainDate.from(startDate),
    endDate: Temporal.PlainDate.from(endDate),
  };
}

/**
 * Moves one occurrence of a series, as the editor does with "this".
 *
 * @param id - The series.
 * @param instance - The occurrence's original start.
 * @param when - Its new time.
 */
async function move(
  id: string,
  instance: string,
  when: ReturnType<typeof london> | ReturnType<typeof days>,
): Promise<void> {
  const response = await call(
    PATCH,
    "PATCH",
    `/api/v1/events/${id}?scope=this&instance=${encodeURIComponent(instance)}`,
    { principal: seed.admin, params: { id }, body: { when } },
  );
  expect(response.status).toBe(200);
}

/**
 * The occurrences of one title in a window, as GET /api/v1/events answers them.
 *
 * @param start - The window's start, ISO.
 * @param end - Its end, ISO.
 * @param title - The title to keep.
 * @returns The occurrences.
 */
async function occurrences(start: string, end: string, title: string) {
  const response = await call(LIST, "GET", `/api/v1/events?start=${start}&end=${end}`, {
    principal: seed.admin,
  });
  expect(response.status).toBe(200);
  return occurrencesResponseSchema
    .parse(await response.json())
    .filter((occurrence) => occurrence.title === title);
}

describe("Tuesdays 09:00 London from 2031-06-03, the 06-10 occurrence moved to Thursday 06-12 15:00", () => {
  let series: CalendarEvent;

  beforeAll(async () => {
    series = await createEvent(db, seed.admin, {
      title: "Choir",
      when: london("2031-06-03T08:00:00Z", "2031-06-03T09:00:00Z"),
      rrule: "FREQ=WEEKLY;BYDAY=TU",
    });
    await move(
      series.id,
      "2031-06-10T08:00:00Z",
      london("2031-06-12T14:00:00Z", "2031-06-12T15:00:00Z"),
    );
  });

  it("never shows at its original slot in a range that holds only that slot", async () => {
    // Tuesday alone: the master's span holds it, the override's (Thursday) doesn't. Before the fix the master was
    // expanded without the override and the occurrence showed here a second time.
    expect(await occurrences("2031-06-10T00:00:00Z", "2031-06-11T00:00:00Z", "Choir")).toEqual([]);
    const thursday = await occurrences("2031-06-12T00:00:00Z", "2031-06-13T00:00:00Z", "Choir");
    expect(thursday.map((o) => [o.eventId, o.originalStart, o.recurring])).toEqual([
      [series.id, "2031-06-10T08:00:00Z", true],
    ]);
  });
});

describe("three Tuesdays from 2031-06-03, the first moved two days earlier, before the master's own span", () => {
  const sunday = ["2031-06-01T00:00:00Z", "2031-06-02T00:00:00Z"] as const;
  let series: CalendarEvent;

  beforeAll(async () => {
    series = await createEvent(db, seed.admin, {
      title: "Recital",
      when: london("2031-06-03T08:00:00Z", "2031-06-03T09:00:00Z"),
      rrule: "FREQ=WEEKLY;BYDAY=TU;COUNT=3",
    });
    await move(
      series.id,
      "2031-06-03T08:00:00Z",
      london("2031-06-01T14:00:00Z", "2031-06-01T15:00:00Z"),
    );
  });

  it("comes back with recurring: true and the series' id in a range that holds only the moved time", async () => {
    // The scenario needs the master's span to miss the range, so the span query finds the override alone.
    const master = await db.event.findUniqueOrThrow({ where: { id: series.id } });
    expect(master.spanStart.getTime()).toBeGreaterThanOrEqual(
      Temporal.Instant.from(sunday[1]).epochMilliseconds,
    );
    const found = await occurrences(sunday[0], sunday[1], "Recital");
    expect(found.map((o) => [o.eventId, o.originalStart, o.recurring])).toEqual([
      [series.id, "2031-06-03T08:00:00Z", true],
    ]);
  });

  it("so the calendar's delete is scoped, and only that occurrence goes", async () => {
    const [moved] = await occurrences(sunday[0], sunday[1], "Recital");
    if (moved === undefined) throw new Error("The moved occurrence is missing.");
    // What the calendar sends: "This event" with the original start for a recurring occurrence, and otherwise a
    // plain delete, which the offline queue sends as `all` and which took the whole series before the fix.
    const scope = moved.recurring
      ? `scope=this&instance=${encodeURIComponent(moved.originalStart)}`
      : "scope=all";
    const response = await call(DELETE, "DELETE", `/api/v1/events/${moved.eventId}?${scope}`, {
      principal: seed.admin,
      params: { id: moved.eventId },
    });
    expect(response.status).toBe(204);
    expect(await occurrences(sunday[0], sunday[1], "Recital")).toEqual([]);
    const rest = await occurrences("2031-06-01T00:00:00Z", "2031-06-30T00:00:00Z", "Recital");
    expect(rest.map((o) => [o.eventId, o.originalStart])).toEqual([
      [series.id, "2031-06-10T08:00:00Z"],
      [series.id, "2031-06-17T08:00:00Z"],
    ]);
  });
});

describe("three-day all-day Mondays from 2031-08-04, the 08-11 occurrence moved to Friday 08-22", () => {
  let series: CalendarEvent;

  beforeAll(async () => {
    series = await createEvent(db, seed.admin, {
      title: "Camp",
      when: days("2031-08-04", "2031-08-07"),
      rrule: "FREQ=WEEKLY;BYDAY=MO",
    });
    await move(series.id, "2031-08-11", days("2031-08-22", "2031-08-25"));
  });

  it("never shows on the last day of its original slot", async () => {
    // Wednesday 08-13 is the third day of the 08-11 slot. The master's lookup of overrides starts the master's length
    // (three days) before the range, so it still finds the override whose original start, Monday, is before the range.
    expect(await occurrences("2031-08-13T06:00:00Z", "2031-08-13T18:00:00Z", "Camp")).toEqual([]);
    const friday = await occurrences("2031-08-22T06:00:00Z", "2031-08-22T18:00:00Z", "Camp");
    expect(friday.map((o) => [o.eventId, o.originalStart, o.recurring])).toEqual([
      [series.id, "2031-08-11", true],
    ]);
  });
});
