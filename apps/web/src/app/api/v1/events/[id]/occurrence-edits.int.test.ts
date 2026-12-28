// occurrence-edits.int.test.ts: editing one occurrence after its override was cleared, switching one occurrence to
// or from all-day, and members set on an imported series reaching its moved occurrences.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { createEvent, getDb, listOccurrences } from "@app/core";
import { Temporal, eventSchema, type Occurrence } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PATCH } from "./route";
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
 * A timed `when` in UTC.
 *
 * @param start - The start, ISO.
 * @param end - The end, ISO.
 * @returns The decoded time.
 */
function utc(start: string, end: string) {
  return {
    allDay: false as const,
    start: Temporal.Instant.from(start),
    end: Temporal.Instant.from(end),
    tzid: "UTC",
  };
}

/**
 * An all-day `when`.
 *
 * @param start - The first day.
 * @param end - The day after the last.
 * @returns The decoded time.
 */
function days(start: string, end: string) {
  return {
    allDay: true as const,
    startDate: Temporal.PlainDate.from(start),
    endDate: Temporal.PlainDate.from(end),
  };
}

/**
 * Sends a scoped PATCH as the admin.
 *
 * @param id - The series.
 * @param scope - `this` or `all`.
 * @param instance - The occurrence's key, for `this`.
 * @param body - The patch.
 * @returns The response.
 */
function patch(id: string, scope: string, instance: string | null, body: unknown) {
  const query =
    instance === null
      ? `scope=${scope}`
      : `scope=${scope}&instance=${encodeURIComponent(instance)}`;
  return call(PATCH, "PATCH", `/api/v1/events/${id}?${query}`, {
    principal: seed.admin,
    params: { id },
    body,
  });
}

/**
 * The occurrences of one title in a window.
 *
 * @param start - The window's start, ISO.
 * @param end - Its end, ISO.
 * @param title - The exact title.
 * @returns The occurrences.
 */
async function occurrences(start: string, end: string, title: string): Promise<Occurrence[]> {
  const rows = await listOccurrences(db, seed.admin, {
    start: Temporal.Instant.from(start),
    end: Temporal.Instant.from(end),
  });
  return rows.filter((row) => row.title === title);
}

describe("an occurrence whose override a change to the series' time cleared", () => {
  // The cleared override stays as a soft-deleted row holding the key in the unique index; creating a second row for
  // the same key raised an unmapped P2002, a 500.
  it("can be edited again, starting from the series rather than the old override", async () => {
    const series = await createEvent(db, seed.admin, {
      title: "Piano",
      when: utc("2032-01-05T16:00:00Z", "2032-01-05T17:00:00Z"),
      rrule: "FREQ=WEEKLY",
      memberIds: [seed.ids.child],
    });
    const key = "2032-01-12T16:00:00Z";
    const first = await patch(series.id, "this", key, { title: "Piano recital" });
    expect(first.status).toBe(200);
    const override = eventSchema.parse(await first.json());
    // A longer lesson: the start, and so every key, stays the same, but the exceptions are cleared.
    const longer = await patch(series.id, "all", null, {
      when: utc("2032-01-05T16:00:00Z", "2032-01-05T17:30:00Z"),
    });
    expect(longer.status).toBe(200);
    expect(
      (await occurrences("2032-01-12T00:00:00Z", "2032-01-13T00:00:00Z", "Piano")).length,
    ).toBe(1);

    const again = await patch(series.id, "this", key, { location: "Hall" });
    expect(again.status).toBe(200);
    const revived = eventSchema.parse(await again.json());
    expect(revived.id).toBe(override.id);
    expect(revived.title).toBe("Piano");
    expect(revived.location).toBe("Hall");
    expect(revived.memberIds).toEqual([seed.ids.child]);
    expect(revived.when).toEqual(utc("2032-01-12T16:00:00Z", "2032-01-12T17:30:00Z"));
    expect(revived.sequence).toBeGreaterThan(override.sequence);
    const shown = await occurrences("2032-01-12T00:00:00Z", "2032-01-13T00:00:00Z", "Piano");
    expect(shown.map((row) => [row.originalStart, row.location, row.eventId])).toEqual([
      [key, "Hall", series.id],
    ]);
  });
});

describe("one occurrence switched between all-day and timed", () => {
  it("saves an all-day occurrence in a timed series under the series' instant key", async () => {
    const series = await createEvent(db, seed.admin, {
      title: "Standup",
      when: utc("2032-02-02T09:00:00Z", "2032-02-02T09:15:00Z"),
      rrule: "FREQ=WEEKLY",
    });
    const key = "2032-02-09T09:00:00Z";
    const response = await patch(series.id, "this", key, {
      when: days("2032-02-09", "2032-02-10"),
    });
    expect(response.status).toBe(200);
    expect(eventSchema.parse(await response.json()).recurrenceId).toBe(key);
    const shown = await occurrences("2032-02-08T00:00:00Z", "2032-02-11T00:00:00Z", "Standup");
    expect(shown.map((row) => [row.originalStart, row.when.allDay, row.eventId])).toEqual([
      [key, true, series.id],
    ]);
  });

  it("saves a timed occurrence in an all-day series under the series' date key", async () => {
    const series = await createEvent(db, seed.admin, {
      title: "Bins",
      when: days("2032-03-01", "2032-03-02"),
      rrule: "FREQ=WEEKLY",
    });
    const response = await patch(series.id, "this", "2032-03-08", {
      when: utc("2032-03-08T07:00:00Z", "2032-03-08T07:30:00Z"),
    });
    expect(response.status).toBe(200);
    expect(eventSchema.parse(await response.json()).recurrenceId).toBe("2032-03-08");
    const shown = await occurrences("2032-03-07T00:00:00Z", "2032-03-10T00:00:00Z", "Bins");
    expect(shown.map((row) => [row.originalStart, row.when.allDay, row.eventId])).toEqual([
      ["2032-03-08", false, series.id],
    ]);
  });
});

describe("an imported series with a moved occurrence", () => {
  // Overrides of an imported series can't be assigned one by one, so before the fix a moved occurrence kept the
  // calendar's defaults whatever the series was given.
  it("gives the moved occurrence the members set on the series, and takes them back with null", async () => {
    const calendar = await db.calendar.create({ data: { name: "School", color: "teal" } });
    const series = await createEvent(db, seed.admin, {
      calendarId: calendar.id,
      title: "PE",
      when: utc("2032-04-05T10:00:00Z", "2032-04-05T11:00:00Z"),
      rrule: "FREQ=WEEKLY;COUNT=3",
    });
    const moved = await patch(series.id, "this", "2032-04-12T10:00:00Z", {
      when: utc("2032-04-13T10:00:00Z", "2032-04-13T11:00:00Z"),
    });
    expect(moved.status).toBe(200);
    // As a feed's sync would leave it: the calendar subscribed, its rows imported.
    await db.calendar.update({ where: { id: calendar.id }, data: { kind: "feed" } });
    await db.event.updateMany({ where: { calendarId: calendar.id }, data: { source: "feed" } });

    const assigned = await patch(series.id, "all", null, { memberIds: [seed.ids.child] });
    expect(assigned.status).toBe(200);
    const window = ["2032-04-01T00:00:00Z", "2032-04-30T00:00:00Z"] as const;
    const shown = await occurrences(...window, "PE");
    expect(shown.map((row) => [row.originalStart, row.memberIds])).toEqual([
      ["2032-04-05T10:00:00Z", [seed.ids.child]],
      ["2032-04-12T10:00:00Z", [seed.ids.child]],
      ["2032-04-19T10:00:00Z", [seed.ids.child]],
    ]);

    expect((await patch(series.id, "all", null, { memberIds: null })).status).toBe(200);
    const reset = await occurrences(...window, "PE");
    expect(reset.map((row) => row.memberIds)).toEqual([[], [], []]);
  });
});
