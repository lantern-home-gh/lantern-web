// todos.int.test.ts: dated to-dos through the API: an unchecked one is an occurrence on the To-dos calendar while that
// calendar is shown, all-day or at its time.

// Its time is on the household's wall clock across DST, and it takes its list's colour and its people; checked ones,
// undated ones, and deleted lists' ones aren't occurrences; the calendar only shows or hides; and calendar feeds never
// carry to-dos.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { TODOS_CALENDAR_NAME, getDb, renderFeed } from "@app/core";
import { Temporal, occurrencesResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { DELETE, PATCH } from "../calendars/[id]/route";
import { call, seedCalendar, type EventSeed } from "./test-support";

vi.mock("@/server/principal", () => import("./test-support"));

const db = getDb();
// Two weeks of Europe/London around the change to summer time on Sunday 30 March 2031.
const RANGE = "start=2031-03-24T00:00:00Z&end=2031-04-07T00:00:00Z";
let seed: EventSeed;
let todos: string;
let listId: string;
let gateId: string;

beforeAll(async () => {
  seed = await seedCalendar();
  todos = (
    await db.calendar.create({ data: { kind: "todos", name: TODOS_CALENDAR_NAME, color: "sky" } })
  ).id;
  const list = await db.list.create({
    data: { name: "House", color: "mint", icon: "✅", type: "todo", sortOrder: 1 },
  });
  listId = list.id;
  const day = (date: string) => new Date(`${date}T00:00:00Z`);
  const items = [
    { text: "Gate", dueDate: day("2031-03-28"), dueTime: "09:00" },
    { text: "Gutters", dueDate: day("2031-03-29") },
    { text: "Bins", dueDate: day("2031-03-31"), dueTime: "09:00" },
    { text: "Fish", dueDate: day("2031-03-29"), checked: true, checkedAt: day("2031-03-28") },
    { text: "Undated" },
  ];
  for (const [index, item] of items.entries()) {
    const row = await db.listItem.create({ data: { ...item, listId, sortOrder: index } });
    if (item.text === "Gate") gateId = row.id;
  }
  // The gate is for two people (LST-8): one occurrence, under each of them.
  for (const memberId of [seed.ids.child, seed.ids.admin]) {
    await db.listItemAssignee.create({ data: { listItemId: gateId, memberId } });
  }
  const gone = await db.list.create({
    data: {
      name: "Old",
      color: "coral",
      icon: "✅",
      type: "todo",
      sortOrder: 2,
      deletedAt: new Date(),
    },
  });
  await db.listItem.create({
    data: { listId: gone.id, text: "Gone", dueDate: day("2031-03-29"), sortOrder: 0 },
  });
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * The range's to-do occurrences, as `title@start`: a timed one's instant, an all-day one's date.
 *
 * @param members - The member filter, if any.
 * @returns The occurrences.
 */
async function range(members?: string): Promise<string[]> {
  const response = await call(
    GET,
    "GET",
    `/api/v1/events?${RANGE}${members === undefined ? "" : `&members=${members}`}`,
    { principal: seed.adult },
  );
  expect(response.status).toBe(200);
  return occurrencesResponseSchema
    .parse(await response.json())
    .filter((o) => o.source === "todo")
    .map(
      (o) => `${o.title}@${o.when.allDay ? o.when.startDate.toString() : o.when.start.toString()}`,
    );
}

/**
 * Shows or hides the To-dos calendar as an admin would.
 *
 * @param visible - Whether it shows.
 */
async function setVisible(visible: boolean): Promise<void> {
  const response = await call(PATCH, "PATCH", `/api/v1/calendars/${todos}`, {
    principal: seed.admin,
    params: { id: todos },
    body: { visible },
  });
  expect(response.status).toBe(200);
}

describe("LST-8: dated to-dos through /api/v1/events", () => {
  // 09:00 is 09:00Z before the change and 08:00Z after it: the time is the household's wall clock.
  it("shows unchecked, dated to-dos on live lists, all-day or at their time across DST", async () => {
    expect(await range()).toEqual([
      "Gate@2031-03-28T09:00:00Z",
      "Gutters@2031-03-29",
      "Bins@2031-03-31T08:00:00Z",
    ]);
    const gate = occurrencesResponseSchema
      .parse(
        await (
          await call(GET, "GET", `/api/v1/events?${RANGE}`, { principal: seed.display })
        ).json(),
      )
      .find((o) => o.source === "todo" && o.title === "Gate");
    expect(gate).toMatchObject({
      calendarId: todos,
      eventId: gateId,
      color: "mint",
      memberIds: [seed.ids.child, seed.ids.admin].sort(),
      todo: { listId },
    });
    expect(gate?.when).toMatchObject({ allDay: false, tzid: "Europe/London" });
  });

  it("shows them only while the To-dos calendar is shown, and follows the member filter", async () => {
    await setVisible(false);
    expect(await range()).toEqual([]);
    await setVisible(true);
    expect(await range(seed.ids.child)).toEqual(["Gate@2031-03-28T09:00:00Z"]);
    expect(await range(seed.ids.admin)).toEqual(["Gate@2031-03-28T09:00:00Z"]);
    expect(await range(seed.ids.adult)).toEqual([]);
  });

  it("takes a to-do off the calendar once it is checked", async () => {
    await db.listItem.update({
      where: { id: gateId },
      data: { checked: true, checkedAt: new Date() },
    });
    expect(await range()).toEqual(["Gutters@2031-03-29", "Bins@2031-03-31T08:00:00Z"]);
    await db.listItem.update({ where: { id: gateId }, data: { checked: false, checkedAt: null } });
  });

  it("lets an admin only show or hide the To-dos calendar, and never delete it", async () => {
    const renamed = await call(PATCH, "PATCH", `/api/v1/calendars/${todos}`, {
      principal: seed.admin,
      params: { id: todos },
      body: { name: "Jobs" },
    });
    expect(renamed.status).toBe(422);
    expect(((await renamed.json()) as { code: string }).code).toBe("read_only_calendar");
    const deleted = await call(DELETE, "DELETE", `/api/v1/calendars/${todos}`, {
      principal: seed.admin,
      params: { id: todos },
    });
    expect(deleted.status).toBe(404);
  });

  // Feeds carry what other calendar apps should show; to-dos stay Lantern's.
  it("never puts to-dos in a calendar feed", async () => {
    const feed = await renderFeed(
      db,
      { name: "Does", memberIds: null, includeImported: false, includeNotes: false },
      { now: Temporal.Instant.from("2031-03-25T12:00:00Z") },
    );
    expect(feed).toContain("BEGIN:VCALENDAR");
    expect(feed).not.toContain("Gutters");
  });
});
