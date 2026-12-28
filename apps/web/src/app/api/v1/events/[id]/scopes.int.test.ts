// scopes.int.test.ts: the edit scopes end to end.

// "this" makes an override (at the shifted instant in a DST week), an override of an override updates the same row,
// deleting the first instance adds an EXDATE, "following" splits the series and moves or drops the later exceptions,
// "following" on the first occurrence is "all", "all" keeps exceptions for a title change and clears them for a time
// change, a COUNT shrinks across a split (also when a changed rule carries it over), all-day series use date keys, bad
// instances are refused, and a series ten years old still finds this week's instance and counts its COUNT from the start.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { createEvent, getDb, listOccurrences } from "@app/core";
import { Temporal, eventSchema, type CalendarEvent } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DELETE, GET, PATCH } from "./route";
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
 * Sends a scoped PATCH.
 *
 * @param id - The series.
 * @param scope - The scope and instance, as the query string.
 * @param body - The patch.
 * @returns The response.
 */
function patch(id: string, scope: string, body: unknown): Promise<Response> {
  return call(PATCH, "PATCH", `/api/v1/events/${id}?${scope}`, {
    principal: seed.admin,
    params: { id },
    body,
  });
}

/**
 * Sends a scoped DELETE.
 *
 * @param id - The series.
 * @param scope - The scope and instance, as the query string.
 * @returns The response.
 */
function remove(id: string, scope: string): Promise<Response> {
  return call(DELETE, "DELETE", `/api/v1/events/${id}?${scope}`, {
    principal: seed.admin,
    params: { id },
  });
}

/**
 * The event as GET shows it.
 *
 * @param id - The row.
 * @returns The event.
 */
async function fetchEvent(id: string): Promise<CalendarEvent> {
  const response = await call(GET, "GET", `/api/v1/events/${id}`, {
    principal: seed.admin,
    params: { id },
  });
  expect(response.status).toBe(200);
  return eventSchema.parse(await response.json());
}

/**
 * The occurrences in a window, as `[key, title, start]` for easy comparison.
 *
 * @param start - The window's start, ISO.
 * @param end - Its end, ISO.
 * @param title - Keep only titles that start with this.
 * @returns The rows.
 */
async function occurrences(start: string, end: string, title: string) {
  const rows = await listOccurrences(db, seed.admin, {
    start: Temporal.Instant.from(start),
    end: Temporal.Instant.from(end),
  });
  return rows
    .filter((row) => row.title.startsWith(title))
    .map((row) => [
      row.originalStart,
      row.title,
      row.when.allDay ? row.when.startDate.toString() : row.when.start.toString(),
      row.eventId,
    ]);
}

/**
 * An instance query.
 *
 * @param scope - The scope.
 * @param instance - The key.
 * @returns The query string.
 */
function at(scope: string, instance: string): string {
  return `scope=${scope}&instance=${encodeURIComponent(instance)}`;
}

describe("a weekly series across the DST change (Mondays 09:00 London from 2031-03-24; clocks move 03-30)", () => {
  let series: CalendarEvent;

  beforeAll(async () => {
    series = await createEvent(db, seed.admin, {
      title: "Swim",
      when: london("2031-03-24T09:00:00Z", "2031-03-24T10:00:00Z"),
      rrule: "FREQ=WEEKLY;BYDAY=MO",
    });
  });

  it("this: an override at the shifted instant, shown in the series", async () => {
    const response = await patch(series.id, at("this", "2031-03-31T08:00:00Z"), {
      title: "Swim gala",
    });
    expect(response.status).toBe(200);
    const override = eventSchema.parse(await response.json());
    expect(override).toMatchObject({
      recurrenceId: "2031-03-31T08:00:00Z",
      rrule: null,
      title: "Swim gala",
      exceptions: 0,
    });
    expect(override.id).not.toBe(series.id);
    expect(await occurrences("2031-03-20T00:00:00Z", "2031-04-10T00:00:00Z", "Swim")).toEqual([
      ["2031-03-24T09:00:00Z", "Swim", "2031-03-24T09:00:00Z", series.id],
      ["2031-03-31T08:00:00Z", "Swim gala", "2031-03-31T08:00:00Z", series.id],
      ["2031-04-07T08:00:00Z", "Swim", "2031-04-07T08:00:00Z", series.id],
    ]);
    expect((await fetchEvent(series.id)).exceptions).toBe(1);
  });

  it("this again: the same override row, with the new field and the old title", async () => {
    const before = await db.event.findFirstOrThrow({
      where: { recurrenceId: "2031-03-31T08:00:00Z", deletedAt: null },
    });
    const response = await patch(series.id, at("this", "2031-03-31T08:00:00Z"), {
      location: "Lido",
    });
    expect(response.status).toBe(200);
    const override = eventSchema.parse(await response.json());
    expect(override).toMatchObject({ id: before.id, title: "Swim gala", location: "Lido" });
    expect(override.sequence).toBe(before.sequence + 1);
    expect(
      await db.event.count({ where: { recurrenceId: "2031-03-31T08:00:00Z", deletedAt: null } }),
    ).toBe(1);
  });

  it("this, deleted: the first instance becomes an EXDATE", async () => {
    expect((await remove(series.id, at("this", "2031-03-24T09:00:00Z"))).status).toBe(204);
    const master = await fetchEvent(series.id);
    expect(master.exdates).toEqual(["2031-03-24T09:00:00Z"]);
    expect(master.exceptions).toBe(2);
    expect(
      (await occurrences("2031-03-20T00:00:00Z", "2031-04-02T00:00:00Z", "Swim")).map(
        (row) => row[0],
      ),
    ).toEqual(["2031-03-31T08:00:00Z"]);
  });

  it("following: the series ends before the instance; a new one starts there and takes the later override", async () => {
    expect(
      (await patch(series.id, at("this", "2031-04-14T08:00:00Z"), { title: "Swim away" })).status,
    ).toBe(200);
    const response = await patch(series.id, at("following", "2031-04-07T08:00:00Z"), {
      title: "Swim 2",
    });
    expect(response.status).toBe(200);
    const next = eventSchema.parse(await response.json());
    expect(next.id).not.toBe(series.id);
    expect(next).toMatchObject({
      title: "Swim 2",
      rrule: "FREQ=WEEKLY;BYDAY=MO",
      recurrenceId: null,
      exceptions: 1,
    });
    expect(next.when.allDay ? "" : next.when.start.toString()).toBe("2031-04-07T08:00:00Z");
    const master = await fetchEvent(series.id);
    expect(master.rrule).toBe("FREQ=WEEKLY;BYDAY=MO;UNTIL=20310407T075959Z");
    expect(master.exceptions).toBe(2);
    expect(await occurrences("2031-03-20T00:00:00Z", "2031-04-23T00:00:00Z", "Swim")).toEqual([
      ["2031-03-31T08:00:00Z", "Swim gala", "2031-03-31T08:00:00Z", series.id],
      ["2031-04-07T08:00:00Z", "Swim 2", "2031-04-07T08:00:00Z", next.id],
      ["2031-04-14T08:00:00Z", "Swim away", "2031-04-14T08:00:00Z", next.id],
      ["2031-04-21T08:00:00Z", "Swim 2", "2031-04-21T08:00:00Z", next.id],
    ]);
    series = next;
  });

  it("following with a new time: the later overrides are dropped, and the first occurrence means all", async () => {
    expect(
      (await patch(series.id, at("this", "2031-04-28T08:00:00Z"), { title: "Swim late" })).status,
    ).toBe(200);
    const response = await patch(series.id, at("following", "2031-04-21T08:00:00Z"), {
      when: london("2031-04-21T10:00:00Z", "2031-04-21T11:00:00Z"),
    });
    expect(response.status).toBe(200);
    const moved = eventSchema.parse(await response.json());
    expect(moved.exceptions).toBe(0);
    expect(await occurrences("2031-04-20T00:00:00Z", "2031-05-06T00:00:00Z", "Swim")).toEqual([
      ["2031-04-21T10:00:00Z", "Swim 2", "2031-04-21T10:00:00Z", moved.id],
      ["2031-04-28T10:00:00Z", "Swim 2", "2031-04-28T10:00:00Z", moved.id],
      ["2031-05-05T10:00:00Z", "Swim 2", "2031-05-05T10:00:00Z", moved.id],
    ]);

    const whole = await patch(moved.id, at("following", "2031-04-21T10:00:00Z"), {
      title: "Swim 3",
    });
    expect(whole.status).toBe(200);
    expect(eventSchema.parse(await whole.json()).id).toBe(moved.id);
    expect(
      (await occurrences("2031-04-20T00:00:00Z", "2031-05-06T00:00:00Z", "Swim")).map(
        (row) => row[1],
      ),
    ).toEqual(["Swim 3", "Swim 3", "Swim 3"]);
  });
});

describe("a daily series with a COUNT", () => {
  let series: CalendarEvent;

  beforeAll(async () => {
    series = await createEvent(db, seed.admin, {
      title: "Run",
      when: {
        allDay: false,
        start: Temporal.Instant.from("2031-06-01T07:00:00Z"),
        end: Temporal.Instant.from("2031-06-01T08:00:00Z"),
        tzid: "UTC",
      },
      rrule: "FREQ=DAILY;COUNT=5",
    });
    expect(
      (await patch(series.id, at("this", "2031-06-03T07:00:00Z"), { title: "Run!" })).status,
    ).toBe(200);
    expect((await remove(series.id, at("this", "2031-06-02T07:00:00Z"))).status).toBe(204);
  });

  it("all with a title keeps the exceptions; all with a time clears them", async () => {
    expect((await fetchEvent(series.id)).exceptions).toBe(2);
    expect((await patch(series.id, "scope=all", { title: "Jog" })).status).toBe(200);
    expect((await fetchEvent(series.id)).exceptions).toBe(2);
    expect(
      (await occurrences("2031-06-01T00:00:00Z", "2031-06-10T00:00:00Z", "Run")).map(
        (row) => row[1],
      ),
    ).toEqual(["Run!"]);
    expect(
      (await occurrences("2031-06-01T00:00:00Z", "2031-06-10T00:00:00Z", "Jog")).map(
        (row) => row[0],
      ),
    ).toEqual(["2031-06-01T07:00:00Z", "2031-06-04T07:00:00Z", "2031-06-05T07:00:00Z"]);

    const response = await patch(series.id, "scope=all", {
      when: {
        allDay: false,
        start: Temporal.Instant.from("2031-06-01T08:00:00Z"),
        end: Temporal.Instant.from("2031-06-01T09:00:00Z"),
        tzid: "UTC",
      },
    });
    expect(response.status).toBe(200);
    expect(eventSchema.parse(await response.json())).toMatchObject({ exceptions: 0, exdates: [] });
    expect(
      (await occurrences("2031-06-01T00:00:00Z", "2031-06-10T00:00:00Z", "Jog")).map(
        (row) => row[2],
      ),
    ).toEqual([
      "2031-06-01T08:00:00Z",
      "2031-06-02T08:00:00Z",
      "2031-06-03T08:00:00Z",
      "2031-06-04T08:00:00Z",
      "2031-06-05T08:00:00Z",
    ]);
    expect(await occurrences("2031-06-01T00:00:00Z", "2031-06-10T00:00:00Z", "Run")).toEqual([]);
  });

  it("following: the COUNT is split between the two series", async () => {
    const response = await patch(series.id, at("following", "2031-06-03T08:00:00Z"), {
      title: "Tail",
    });
    expect(response.status).toBe(200);
    expect(eventSchema.parse(await response.json()).rrule).toBe("FREQ=DAILY;COUNT=3");
    expect((await fetchEvent(series.id)).rrule).toBe("FREQ=DAILY;UNTIL=20310603T075959Z");
    expect(
      (await occurrences("2031-06-01T00:00:00Z", "2031-06-10T00:00:00Z", "Jog")).map(
        (row) => row[0],
      ),
    ).toEqual(["2031-06-01T08:00:00Z", "2031-06-02T08:00:00Z"]);
    expect(
      (await occurrences("2031-06-01T00:00:00Z", "2031-06-10T00:00:00Z", "Tail")).map(
        (row) => row[0],
      ),
    ).toEqual(["2031-06-03T08:00:00Z", "2031-06-04T08:00:00Z", "2031-06-05T08:00:00Z"]);
  });

  it("refuses a missing, malformed, or unknown instance", async () => {
    expect((await patch(series.id, "scope=this", { title: "x" })).status).toBe(400);
    const malformed = await patch(series.id, at("this", "2031-06-01"), { title: "x" });
    expect(malformed.status).toBe(422);
    expect(((await malformed.json()) as { code: string }).code).toBe("invalid_instance");
    const unknown = await patch(series.id, at("this", "2031-06-01T09:00:00Z"), { title: "x" });
    expect(unknown.status).toBe(422);
    expect(((await unknown.json()) as { code: string }).code).toBe("unknown_instance");
  });
});

describe("an all-day weekly series", () => {
  it("uses date keys for this and following", async () => {
    const series = await createEvent(db, seed.admin, {
      title: "Market",
      when: {
        allDay: true,
        startDate: Temporal.PlainDate.from("2031-07-05"),
        endDate: Temporal.PlainDate.from("2031-07-06"),
      },
      rrule: "FREQ=WEEKLY",
    });
    const response = await patch(series.id, at("this", "2031-07-12"), { title: "Market fair" });
    expect(response.status).toBe(200);
    expect(eventSchema.parse(await response.json()).recurrenceId).toBe("2031-07-12");
    expect((await remove(series.id, at("following", "2031-07-19"))).status).toBe(204);
    expect((await fetchEvent(series.id)).rrule).toBe("FREQ=WEEKLY;UNTIL=20310718");
    expect(await occurrences("2031-07-01T00:00:00Z", "2031-08-10T00:00:00Z", "Market")).toEqual([
      ["2031-07-05", "Market", "2031-07-05", series.id],
      ["2031-07-12", "Market fair", "2031-07-12", series.id],
    ]);
  });
});

describe("a weekly series of ten whose days change at the sixth (Mondays 09:00 UTC from 2031-09-01)", () => {
  it("following: the COUNT the changed rule carries over still counts the whole series", async () => {
    // The editor rebuilds a changed repeat with the stored COUNT; kept as sent, the new half would have ten
    // occurrences of its own after the five left behind.
    const series = await createEvent(db, seed.admin, {
      title: "Lesson",
      when: {
        allDay: false,
        start: Temporal.Instant.from("2031-09-01T09:00:00Z"),
        end: Temporal.Instant.from("2031-09-01T10:00:00Z"),
        tzid: "UTC",
      },
      rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=10",
    });
    const response = await patch(series.id, at("following", "2031-10-06T09:00:00Z"), {
      rrule: "FREQ=WEEKLY;BYDAY=MO,WE;COUNT=10",
    });
    expect(response.status).toBe(200);
    expect(eventSchema.parse(await response.json()).rrule).toBe("FREQ=WEEKLY;BYDAY=MO,WE;COUNT=5");
    expect((await fetchEvent(series.id)).rrule).toBe("FREQ=WEEKLY;BYDAY=MO;UNTIL=20311006T085959Z");
    expect(
      (await occurrences("2031-09-01T00:00:00Z", "2032-01-01T00:00:00Z", "Lesson")).map(
        (row) => row[2],
      ),
    ).toEqual([
      "2031-09-01T09:00:00Z",
      "2031-09-08T09:00:00Z",
      "2031-09-15T09:00:00Z",
      "2031-09-22T09:00:00Z",
      "2031-09-29T09:00:00Z",
      "2031-10-06T09:00:00Z",
      "2031-10-08T09:00:00Z",
      "2031-10-13T09:00:00Z",
      "2031-10-15T09:00:00Z",
      "2031-10-20T09:00:00Z",
    ]);
  });
});

// Issue #1336: finding an instance walked the series from its start and gave up after 2,000 occurrences, so an
// instance of a daily series more than about 5.5 years old was refused as `unknown_instance`, and a COUNT split
// counted at most 2,000 before it.
describe("a daily series started ten years ago", () => {
  it("this: an override of this week's instance", async () => {
    const series = await createEvent(db, seed.admin, {
      title: "Feed",
      when: {
        allDay: false,
        start: Temporal.Instant.from("2021-06-01T07:00:00Z"),
        end: Temporal.Instant.from("2021-06-01T07:15:00Z"),
        tzid: "UTC",
      },
      rrule: "FREQ=DAILY",
    });
    const response = await patch(series.id, at("this", "2031-06-18T07:00:00Z"), {
      title: "Feed (vet)",
    });
    expect(response.status).toBe(200);
    expect(await occurrences("2031-06-17T00:00:00Z", "2031-06-20T00:00:00Z", "Feed")).toEqual([
      ["2031-06-17T07:00:00Z", "Feed", "2031-06-17T07:00:00Z", series.id],
      ["2031-06-18T07:00:00Z", "Feed (vet)", "2031-06-18T07:00:00Z", series.id],
      ["2031-06-19T07:00:00Z", "Feed", "2031-06-19T07:00:00Z", series.id],
    ]);
  });

  it("following: a COUNT is split by every occurrence since the start", async () => {
    // 2021-06-01 to 2031-06-01 is 3,652 days, so 3,652 of the 4,000 come before the split.
    const series = await createEvent(db, seed.admin, {
      title: "Pill",
      when: {
        allDay: false,
        start: Temporal.Instant.from("2021-06-01T08:00:00Z"),
        end: Temporal.Instant.from("2021-06-01T08:05:00Z"),
        tzid: "UTC",
      },
      rrule: "FREQ=DAILY;COUNT=4000",
    });
    const response = await patch(series.id, at("following", "2031-06-01T08:00:00Z"), {
      title: "New pill",
    });
    expect(response.status).toBe(200);
    expect(eventSchema.parse(await response.json()).rrule).toBe("FREQ=DAILY;COUNT=348");
  });
});
