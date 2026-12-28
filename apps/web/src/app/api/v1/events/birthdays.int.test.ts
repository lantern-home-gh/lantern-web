// birthdays.int.test.ts: birthdays through the API: a member's birthday is a yearly all-day occurrence on the birthdays
// calendar (Feb 29 on Feb 28 in 2031).

// It follows the member filter, hiding the calendar removes it, the calendar refuses every other change and can't be
// deleted, and the editor's picker leaves it out (it is listed last).

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { BIRTHDAYS_CALENDAR_NAME, getDb } from "@app/core";
import { nowInstant, calendarsResponseSchema, occurrencesResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { GET as GET_CALENDARS } from "../calendars/route";
import { DELETE, PATCH } from "../calendars/[id]/route";
import { call, seedCalendar, type EventSeed } from "./test-support";

vi.mock("@/server/principal", () => import("./test-support"));

const db = getDb();
const FEBRUARY = "start=2031-02-01T00:00:00Z&end=2031-03-01T00:00:00Z";
let seed: EventSeed;
let birthdays: string;

beforeAll(async () => {
  seed = await seedCalendar();
  birthdays = (
    await db.calendar.create({
      data: { kind: "birthdays", name: BIRTHDAYS_CALENDAR_NAME, color: "coral" },
    })
  ).id;
  await db.member.update({
    where: { id: seed.ids.child },
    data: { birthday: new Date("2020-02-29T00:00:00Z") },
  });
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * February 2031's occurrences, as `title:startDate:source`.
 *
 * @param members - The member filter, if any.
 * @returns The occurrences.
 */
async function february(members?: string): Promise<string[]> {
  const response = await call(
    GET,
    "GET",
    `/api/v1/events?${FEBRUARY}${members === undefined ? "" : `&members=${members}`}`,
    { principal: seed.adult },
  );
  expect(response.status).toBe(200);
  return occurrencesResponseSchema
    .parse(await response.json())
    .map((o) => `${o.title}:${o.when.allDay ? o.when.startDate.toString() : "?"}:${o.source}`);
}

describe("MEM-3: birthdays through /api/v1/events", () => {
  it("expands each member's birthday as a read-only all-day occurrence, Feb 29 on Feb 28", async () => {
    expect(await february()).toEqual(["Kit:2031-02-28:birthday"]);
    const [kit] = occurrencesResponseSchema.parse(
      await (
        await call(GET, "GET", `/api/v1/events?${FEBRUARY}`, { principal: seed.display })
      ).json(),
    );
    expect(kit).toMatchObject({
      eventId: seed.ids.child,
      calendarId: birthdays,
      memberIds: [seed.ids.child],
      color: "sky",
      recurring: true,
    });
    expect(await february(seed.ids.adult)).toEqual([]);
    expect(await february(seed.ids.child)).toEqual(["Kit:2031-02-28:birthday"]);
  });

  it("lists the birthdays calendar last, and lets an admin only show or hide it", async () => {
    const list = calendarsResponseSchema.parse(
      await (
        await call(GET_CALENDARS, "GET", "/api/v1/calendars", { principal: seed.adult })
      ).json(),
    );
    expect(list.map((c) => `${c.name}:${c.kind}`)).toEqual(["Family:local", "Birthdays:birthdays"]);

    const renamed = await call(PATCH, "PATCH", `/api/v1/calendars/${birthdays}`, {
      principal: seed.admin,
      params: { id: birthdays },
      body: { name: "Cakes" },
    });
    expect(renamed.status).toBe(422);
    expect(((await renamed.json()) as { code: string }).code).toBe("read_only_calendar");
    const deleted = await call(DELETE, "DELETE", `/api/v1/calendars/${birthdays}`, {
      principal: seed.admin,
      params: { id: birthdays },
    });
    expect(deleted.status).toBe(404);

    const hidden = await call(PATCH, "PATCH", `/api/v1/calendars/${birthdays}`, {
      principal: seed.admin,
      params: { id: birthdays },
      body: { visible: false },
    });
    expect(hidden.status).toBe(200);
    expect(await february()).toEqual([]);
  });

  it("follows the member's profile: a cleared birthday is gone at once", async () => {
    await db.calendar.update({ where: { id: birthdays }, data: { visible: true } });
    expect(await february()).toEqual(["Kit:2031-02-28:birthday"]);
    await db.member.update({ where: { id: seed.ids.child }, data: { birthday: null } });
    expect(await february()).toEqual([]);
    expect(nowInstant()).toBeDefined();
  });
});
