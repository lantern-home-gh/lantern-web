// editor-bodies.int.test.ts: the calendar editor's own bodies at each scope, built by its form functions.

// The editor used to send every field it shows, and the server read their presence as a change: "following" dropped
// the later EXDATEs and overrides even for a title change, "all" stored the form's simple rule without the UNTIL a split
// had given the earlier half (repeating every occurrence of the later half), "this" reset an override's own members to
// the master's, and an override's own title, sent back, renamed the series. A change at "following" made from a moved
// override now reaches it too. These open the editor through its own `openEventForm`, send what it sends, old and new,
// and check that nothing nobody chose changes.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { createEvent, getDb, listOccurrences } from "@app/core";
import { Temporal, eventSchema, type CalendarEvent, type Occurrence } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  openEventForm,
  toEventUpdateBody,
  type OpenedEvent,
} from "@/app/app/screens/calendar/form";
import { DELETE, GET, PATCH } from "./route";
import { call, seedCalendar, type EventSeed } from "../test-support";

vi.mock("@/server/principal", () => import("../test-support"));

const db = getDb();
const ZONE = "Europe/London";
let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * A scoped PATCH, as the editor's mutation sends it.
 *
 * @param id - The event the occurrence names.
 * @param query - The scope and instance.
 * @param body - The body.
 * @returns The event the change landed on.
 */
async function patch(id: string, query: string, body: unknown): Promise<CalendarEvent> {
  const response = await call(PATCH, "PATCH", `/api/v1/events/${id}?${query}`, {
    principal: seed.admin,
    params: { id },
    body,
  });
  expect(response.status).toBe(200);
  return eventSchema.parse(await response.json());
}

/**
 * The event as GET shows it, as the editor fetches it on opening.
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
 * The occurrences of a title in June and July 2031.
 *
 * @param title - Keep only titles that start with this.
 * @returns The occurrences, in order.
 */
async function occurrencesOf(title: string): Promise<Occurrence[]> {
  const rows = await listOccurrences(db, seed.admin, {
    start: Temporal.Instant.from("2031-06-01T00:00:00Z"),
    end: Temporal.Instant.from("2031-08-01T00:00:00Z"),
  });
  return rows.filter((row) => row.title.startsWith(title));
}

/**
 * The occurrences as `[start, title]`, for comparing.
 *
 * @param rows - The occurrences.
 * @returns The pairs.
 */
function startsAndTitles(rows: readonly Occurrence[]): [string, string][] {
  return rows.map((row) => [
    row.when.allDay ? row.when.startDate.toString() : row.when.start.toString(),
    row.title,
  ]);
}

/**
 * Opens the editor on an occurrence through the calendar's own `openEventForm`, with GET as its fetch, and what the
 * editor measures its bodies against.
 *
 * @param occurrence - The occurrence tapped.
 * @returns The master and what the editor opened with.
 */
async function openEditor(
  occurrence: Occurrence,
): Promise<{ master: CalendarEvent; opened: OpenedEvent }> {
  const { form, master } = await openEventForm(occurrence, fetchEvent, ZONE);
  return { master, opened: { form, rrule: master.rrule } };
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

/**
 * The occurrence starting at an instant.
 *
 * @param rows - The occurrences.
 * @param start - The start, ISO.
 * @returns It.
 * @throws Error when there is none.
 */
function startingAt(rows: readonly Occurrence[], start: string): Occurrence {
  const found = rows.find((row) => !row.when.allDay && row.when.start.toString() === start);
  if (found === undefined) throw new Error(`No occurrence at ${start}.`);
  return found;
}

describe("a weekly series split from the editor (Mondays 09:00 London from 2031-06-02)", () => {
  let series: CalendarEvent;

  beforeAll(async () => {
    series = await createEvent(db, seed.admin, {
      title: "Standup",
      when: {
        allDay: false,
        start: Temporal.Instant.from("2031-06-02T08:00:00Z"),
        end: Temporal.Instant.from("2031-06-02T08:15:00Z"),
        tzid: ZONE,
      },
      rrule: "FREQ=WEEKLY;BYDAY=MO",
    });
    // A deleted occurrence and a moved one, both after the split to come.
    const deleted = await call(
      DELETE,
      "DELETE",
      `/api/v1/events/${series.id}?${at("this", "2031-06-23T08:00:00Z")}`,
      {
        principal: seed.admin,
        params: { id: series.id },
      },
    );
    expect(deleted.status).toBe(204);
    await patch(series.id, at("this", "2031-06-30T08:00:00Z"), {
      when: {
        allDay: false,
        start: "2031-06-30T09:00:00Z",
        end: "2031-06-30T09:15:00Z",
        tzid: ZONE,
      },
    });
  });

  it("following with every field sent back: the later EXDATE and override move to the new series", async () => {
    const { master, opened } = await openEditor(
      startingAt(await occurrencesOf("Standup"), "2031-06-16T08:00:00Z"),
    );
    // The body older editors send, with the occurrence's time, the series' rule, and the members.
    const body = toEventUpdateBody({ ...opened.form, title: "Standup (new room)" }, ZONE);
    expect(body).toMatchObject({ rrule: master.rrule, memberIds: null });
    expect(body.when).toBeDefined();
    const next = await patch(series.id, at("following", "2031-06-16T08:00:00Z"), body);
    expect(next).toMatchObject({ exdates: ["2031-06-23T08:00:00Z"], exceptions: 2 });
    expect(startsAndTitles(await occurrencesOf("Standup"))).toEqual([
      ["2031-06-02T08:00:00Z", "Standup"],
      ["2031-06-09T08:00:00Z", "Standup"],
      ["2031-06-16T08:00:00Z", "Standup (new room)"],
      ["2031-06-30T09:00:00Z", "Standup"],
      ["2031-07-07T08:00:00Z", "Standup (new room)"],
      ["2031-07-14T08:00:00Z", "Standup (new room)"],
      ["2031-07-21T08:00:00Z", "Standup (new room)"],
      ["2031-07-28T08:00:00Z", "Standup (new room)"],
    ]);
  });

  it("all on the earlier half: a rename keeps its UNTIL, and nothing repeats", async () => {
    const { master, opened } = await openEditor(
      startingAt(await occurrencesOf("Standup"), "2031-06-09T08:00:00Z"),
    );
    expect(master.rrule).toBe("FREQ=WEEKLY;BYDAY=MO;UNTIL=20310616T075959Z");
    const body = toEventUpdateBody({ ...opened.form, title: "Standup (old room)" }, ZONE, {
      seriesWhen: master.when,
      opened,
    });
    expect(body).not.toHaveProperty("rrule");
    const renamed = await patch(series.id, "scope=all", body);
    expect(renamed.rrule).toBe("FREQ=WEEKLY;BYDAY=MO;UNTIL=20310616T075959Z");
    expect(startsAndTitles(await occurrencesOf("Standup"))).toEqual([
      ["2031-06-02T08:00:00Z", "Standup (old room)"],
      ["2031-06-09T08:00:00Z", "Standup (old room)"],
      ["2031-06-16T08:00:00Z", "Standup (new room)"],
      ["2031-06-30T09:00:00Z", "Standup"],
      ["2031-07-07T08:00:00Z", "Standup (new room)"],
      ["2031-07-14T08:00:00Z", "Standup (new room)"],
      ["2031-07-21T08:00:00Z", "Standup (new room)"],
      ["2031-07-28T08:00:00Z", "Standup (new room)"],
    ]);
  });
});

describe("a series cut short by a following delete (every other Thursday 17:00 London from 2031-06-05)", () => {
  it("all: a rename from the editor brings back none of the deleted occurrences, and keeps the exceptions", async () => {
    const series = await createEvent(db, seed.admin, {
      title: "Piano",
      when: {
        allDay: false,
        start: Temporal.Instant.from("2031-06-05T16:00:00Z"),
        end: Temporal.Instant.from("2031-06-05T16:30:00Z"),
        tzid: ZONE,
      },
      rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TH",
    });
    const cut = await call(
      DELETE,
      "DELETE",
      `/api/v1/events/${series.id}?${at("following", "2031-07-17T16:00:00Z")}`,
      {
        principal: seed.admin,
        params: { id: series.id },
      },
    );
    expect(cut.status).toBe(204);
    await patch(series.id, at("this", "2031-06-19T16:00:00Z"), { location: "Hall" });
    const { master, opened } = await openEditor(
      startingAt(await occurrencesOf("Piano"), "2031-06-05T16:00:00Z"),
    );
    expect(master).toMatchObject({
      rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TH;UNTIL=20310717T155959Z",
      exceptions: 1,
    });
    const renamed = await patch(
      series.id,
      "scope=all",
      toEventUpdateBody({ ...opened.form, title: "Piano lesson" }, ZONE, {
        seriesWhen: master.when,
        opened,
      }),
    );
    expect(renamed).toMatchObject({ rrule: master.rrule, exceptions: 1 });
    expect(startsAndTitles(await occurrencesOf("Piano"))).toEqual([
      ["2031-06-05T16:00:00Z", "Piano lesson"],
      ["2031-06-19T16:00:00Z", "Piano"],
      ["2031-07-03T16:00:00Z", "Piano lesson"],
    ]);
  });
});

describe("an override with members of its own (Wednesdays 18:00 London from 2031-06-04, the admin's)", () => {
  it("this: a title change from the editor keeps the occurrence's members", async () => {
    const series = await createEvent(db, seed.admin, {
      title: "Swim",
      when: {
        allDay: false,
        start: Temporal.Instant.from("2031-06-04T17:00:00Z"),
        end: Temporal.Instant.from("2031-06-04T18:00:00Z"),
        tzid: ZONE,
      },
      rrule: "FREQ=WEEKLY;BYDAY=WE",
      memberIds: [seed.ids.admin],
    });
    const override = await patch(series.id, at("this", "2031-06-11T17:00:00Z"), {
      memberIds: [seed.ids.child],
    });
    const occurrence = startingAt(await occurrencesOf("Swim"), "2031-06-11T17:00:00Z");
    expect(occurrence.sourceEventId).toBe(override.id);
    const { opened } = await openEditor(occurrence);
    expect(opened.form).toMatchObject({ membersManual: true, memberIds: [seed.ids.child] });
    const body = toEventUpdateBody({ ...opened.form, title: "Swim gala" }, ZONE, { opened });
    expect(body).not.toHaveProperty("memberIds");
    const changed = await patch(series.id, at("this", "2031-06-11T17:00:00Z"), body);
    expect(changed).toMatchObject({
      id: override.id,
      title: "Swim gala",
      membersManual: true,
      memberIds: [seed.ids.child],
    });
    expect((await fetchEvent(series.id)).memberIds).toEqual([seed.ids.admin]);
  });
});

describe("a moved override edited at following (Tuesdays 17:00 London from 2031-06-03)", () => {
  let series: CalendarEvent;

  beforeAll(async () => {
    series = await createEvent(db, seed.admin, {
      title: "Rehearsal",
      when: {
        allDay: false,
        start: Temporal.Instant.from("2031-06-03T16:00:00Z"),
        end: Temporal.Instant.from("2031-06-03T17:00:00Z"),
        tzid: ZONE,
      },
      rrule: "FREQ=WEEKLY;BYDAY=TU",
    });
    // Two occurrences moved an hour later.
    for (const day of ["2031-06-17", "2031-07-01"]) {
      await patch(series.id, at("this", `${day}T16:00:00Z`), {
        when: { allDay: false, start: `${day}T17:00:00Z`, end: `${day}T18:00:00Z`, tzid: ZONE },
      });
    }
  });

  it("a rename reaches the occurrence it was made from, which keeps its own time", async () => {
    // The override moves to the new series with the later exceptions; it used to move as it was, so the rename
    // reached every occurrence after it but not the one the person had edited.
    const tapped = startingAt(await occurrencesOf("Rehearsal"), "2031-06-17T17:00:00Z");
    const { master, opened } = await openEditor(tapped);
    const body = toEventUpdateBody({ ...opened.form, title: "Rehearsal (hall)" }, ZONE, {
      opened,
    });
    expect(body).toEqual({ title: "Rehearsal (hall)" });
    await patch(master.id, at("following", tapped.originalStart), body);
    expect(startsAndTitles(await occurrencesOf("Rehearsal"))).toEqual([
      ["2031-06-03T16:00:00Z", "Rehearsal"],
      ["2031-06-10T16:00:00Z", "Rehearsal"],
      ["2031-06-17T17:00:00Z", "Rehearsal (hall)"],
      ["2031-06-24T16:00:00Z", "Rehearsal (hall)"],
      // A later override keeps its own values, as for "all".
      ["2031-07-01T17:00:00Z", "Rehearsal"],
      ["2031-07-08T16:00:00Z", "Rehearsal (hall)"],
      ["2031-07-15T16:00:00Z", "Rehearsal (hall)"],
      ["2031-07-22T16:00:00Z", "Rehearsal (hall)"],
      ["2031-07-29T16:00:00Z", "Rehearsal (hall)"],
    ]);
  });

  it("a time set back to the rule's moves the occurrence back", async () => {
    // The rule's own time is no change of the series' time, so the exceptions move; the override it was made from
    // used to move with them still an hour late, and the change was lost.
    const tapped = startingAt(await occurrencesOf("Rehearsal"), "2031-07-01T17:00:00Z");
    const { master, opened } = await openEditor(tapped);
    expect(opened.form).toMatchObject({ startTime: "18:00", endTime: "19:00" });
    const body = toEventUpdateBody({ ...opened.form, startTime: "17:00", endTime: "18:00" }, ZONE, {
      opened,
    });
    expect(Object.keys(body)).toEqual(["when"]);
    const next = await patch(master.id, at("following", tapped.originalStart), body);
    expect(next.exceptions).toBe(1);
    expect(startsAndTitles(await occurrencesOf("Rehearsal")).slice(4)).toEqual([
      ["2031-07-01T16:00:00Z", "Rehearsal"],
      ["2031-07-08T16:00:00Z", "Rehearsal (hall)"],
      ["2031-07-15T16:00:00Z", "Rehearsal (hall)"],
      ["2031-07-22T16:00:00Z", "Rehearsal (hall)"],
      ["2031-07-29T16:00:00Z", "Rehearsal (hall)"],
    ]);
  });
});

describe("an override with a title of its own (Thursdays 17:00 London from 2031-06-05)", () => {
  it("all: a location change from the editor leaves the series' title", async () => {
    // The form holds the override's own title; sent back unchanged, it renamed the whole series.
    const series = await createEvent(db, seed.admin, {
      title: "Soccer",
      when: {
        allDay: false,
        start: Temporal.Instant.from("2031-06-05T16:00:00Z"),
        end: Temporal.Instant.from("2031-06-05T17:00:00Z"),
        tzid: ZONE,
      },
      rrule: "FREQ=WEEKLY;BYDAY=TH",
    });
    await patch(series.id, at("this", "2031-06-12T16:00:00Z"), { title: "Soccer (away)" });
    const { master, opened } = await openEditor(
      startingAt(await occurrencesOf("Soccer"), "2031-06-12T16:00:00Z"),
    );
    expect(opened.form.title).toBe("Soccer (away)");
    const body = toEventUpdateBody({ ...opened.form, location: "Pitch 2" }, ZONE, {
      seriesWhen: master.when,
      opened,
    });
    expect(body).toEqual({ location: "Pitch 2" });
    const changed = await patch(series.id, "scope=all", body);
    expect(changed).toMatchObject({ title: "Soccer", location: "Pitch 2", exceptions: 1 });
    expect(startsAndTitles(await occurrencesOf("Soccer")).slice(0, 3)).toEqual([
      ["2031-06-05T16:00:00Z", "Soccer"],
      ["2031-06-12T16:00:00Z", "Soccer (away)"],
      ["2031-06-19T16:00:00Z", "Soccer"],
    ]);
  });
});
