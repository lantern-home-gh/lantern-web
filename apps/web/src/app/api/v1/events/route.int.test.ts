// route.int.test.ts: /api/v1/events answers 401 without credentials.

// POST creates single and recurring events for admins, adults, and displays (403 for a child and a contributor),
// refuses bad shapes (400 from the schema, 422 from the calendar), refuses a reused id, and publishes an `event`
// notice; GET expands the range, filters by member, resolves members from the calendar's defaults, and still shows a
// daily series ten years old, and a series whose next day never comes.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { eventSchema, occurrencesResponseSchema, type NewEventBody } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { call, noticeNumber, seedCalendar, type EventSeed } from "./test-support";

vi.mock("@/server/principal", () => import("./test-support"));

let seed: EventSeed;
const PIANO_ID = "0199e100-0000-7000-8000-000000000001";

const piano: NewEventBody = {
  id: PIANO_ID,
  title: "Piano",
  when: {
    allDay: false,
    start: "2026-09-07T15:00:00Z",
    end: "2026-09-07T15:30:00Z",
    tzid: "Europe/London",
  },
  rrule: "FREQ=WEEKLY;BYDAY=MO",
};

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

describe("POST /api/v1/events", () => {
  it("answers 401 without credentials and 403 for a child and a contributor", async () => {
    expect((await call(POST, "POST", "/api/v1/events", { body: piano })).status).toBe(401);
    for (const principal of [seed.child, seed.contributor]) {
      const response = await call(POST, "POST", "/api/v1/events", { principal, body: piano });
      expect(response.status).toBe(403);
    }
  });

  it("creates a weekly series on the default calendar with the client's id, and publishes a notice", async () => {
    const response = await call(POST, "POST", "/api/v1/events", {
      principal: seed.adult,
      body: piano,
    });
    expect(response.status).toBe(201);
    const event = eventSchema.parse(await response.json());
    expect(event).toMatchObject({
      id: PIANO_ID,
      calendarId: seed.calendarId,
      sequence: 0,
      title: "Piano",
      rrule: "FREQ=WEEKLY;BYDAY=MO",
      membersManual: false,
      memberIds: [],
      source: "local",
    });
    expect(event.when.allDay ? null : event.when.start.toString()).toBe("2026-09-07T15:00:00Z");
    expect(await noticeNumber(seed, 1)).toEqual({ entities: ["event"], ids: [PIANO_ID] });
  });

  it("refuses the same id again, with 409 `exists`", async () => {
    const response = await call(POST, "POST", "/api/v1/events", {
      principal: seed.admin,
      body: piano,
    });
    expect(response.status).toBe(409);
    expect(((await response.json()) as { code: string }).code).toBe("exists");
  });

  it("lets a display create an all-day event with members assigned by hand", async () => {
    const response = await call(POST, "POST", "/api/v1/events", {
      principal: seed.display,
      body: {
        title: "Trip",
        when: { allDay: true, startDate: "2026-07-10", endDate: "2026-07-13" },
        memberIds: [seed.ids.child, seed.ids.admin],
      },
    });
    expect(response.status).toBe(201);
    const event = eventSchema.parse(await response.json());
    expect(event.membersManual).toBe(true);
    expect([...event.memberIds].sort()).toEqual([seed.ids.admin, seed.ids.child].sort());
    expect(await noticeNumber(seed, 2)).toEqual({ entities: ["event"], ids: [event.id] });
  });

  it("refuses an end before the start (422), an all-day event without dates (400), a bad rule, an unknown calendar, and an unknown member", async () => {
    const cases: [NewEventBody | Record<string, unknown>, number, string | null][] = [
      [
        { ...piano, id: undefined, when: { ...piano.when, end: "2026-09-07T14:00:00Z" } },
        422,
        "end_before_start",
      ],
      [{ title: "x", when: { allDay: true, start: "2026-09-07T14:00:00Z" } }, 400, null],
      [{ ...piano, id: undefined, rrule: "FREQ=HOURLY" }, 422, "invalid_rrule"],
      [
        { ...piano, id: undefined, calendarId: "0199e100-0000-7000-8000-0000000000ff" },
        422,
        "unknown_calendar",
      ],
      [
        { ...piano, id: undefined, memberIds: ["0199e100-0000-7000-8000-0000000000ff"] },
        422,
        "unknown_member",
      ],
    ];
    for (const [body, status, code] of cases) {
      const response = await call(POST, "POST", "/api/v1/events", { principal: seed.admin, body });
      expect(response.status, JSON.stringify(body)).toBe(status);
      if (code !== null) expect(((await response.json()) as { code: string }).code).toBe(code);
    }
    expect(seed.notices).toHaveLength(2);
  });
});

describe("GET /api/v1/events", () => {
  it("answers 401 without credentials and 400 for a backwards or oversized range", async () => {
    expect(
      (await call(GET, "GET", "/api/v1/events?start=2026-09-01T00:00:00Z&end=2026-10-01T00:00:00Z"))
        .status,
    ).toBe(401);
    const backwards = await call(
      GET,
      "GET",
      "/api/v1/events?start=2026-10-01T00:00:00Z&end=2026-09-01T00:00:00Z",
      {
        principal: seed.child,
      },
    );
    expect(backwards.status).toBe(400);
    const huge = await call(
      GET,
      "GET",
      "/api/v1/events?start=2026-01-01T00:00:00Z&end=2028-01-01T00:00:00Z",
      {
        principal: seed.child,
      },
    );
    expect(huge.status).toBe(400);
  });

  it("expands the series into the range, with the calendar's default member and their colour", async () => {
    const response = await call(
      GET,
      "GET",
      "/api/v1/events?start=2026-09-01T00:00:00Z&end=2026-09-22T00:00:00Z",
      {
        principal: seed.child,
      },
    );
    expect(response.status).toBe(200);
    const occurrences = occurrencesResponseSchema.parse(await response.json());
    expect(occurrences.map((o) => [o.eventId, o.originalStart, o.memberIds])).toEqual([
      [PIANO_ID, "2026-09-07T15:00:00Z", [seed.ids.adult]],
      [PIANO_ID, "2026-09-14T15:00:00Z", [seed.ids.adult]],
      [PIANO_ID, "2026-09-21T15:00:00Z", [seed.ids.adult]],
    ]);
    // The adult's colour in the seed.
    expect(occurrences[0]?.color).toBe("mint");
  });

  it("filters by member, and finds the all-day trip on its days", async () => {
    const range = "start=2026-07-01T00:00:00Z&end=2026-08-01T00:00:00Z";
    const forChild = await call(GET, "GET", `/api/v1/events?${range}&members=${seed.ids.child}`, {
      principal: seed.display,
    });
    const trips = occurrencesResponseSchema.parse(await forChild.json());
    expect(trips.map((o) => o.title)).toEqual(["Trip"]);
    expect(trips[0]?.when.allDay ? trips[0].when.endDate.toString() : null).toBe("2026-07-13");

    const forAdult = await call(GET, "GET", `/api/v1/events?${range}&members=${seed.ids.adult}`, {
      principal: seed.display,
    });
    expect(occurrencesResponseSchema.parse(await forAdult.json())).toEqual([]);
  });

  // Issue #1336: a series past 2,000 occurrences since its start (a daily one from 2016) used to show nothing.
  it("shows this week's occurrences of a daily series started ten years ago", async () => {
    const created = await call(POST, "POST", "/api/v1/events", {
      principal: seed.admin,
      body: {
        title: "Vitamins",
        when: {
          allDay: false,
          start: "2016-10-24T08:00:00Z",
          end: "2016-10-24T08:05:00Z",
          tzid: "Europe/London",
        },
        rrule: "FREQ=DAILY",
        memberIds: [seed.ids.admin],
      },
    });
    expect(created.status).toBe(201);

    const response = await call(
      GET,
      "GET",
      `/api/v1/events?start=2026-10-22T00:00:00Z&end=2026-10-26T00:00:00Z&members=${seed.ids.admin}`,
      { principal: seed.child },
    );
    expect(response.status).toBe(200);
    const occurrences = occurrencesResponseSchema.parse(await response.json());
    // 09:00 in London each day, an hour later in UTC once the clocks go back on the 25th.
    expect(occurrences.map((o) => [o.title, o.originalStart])).toEqual([
      ["Vitamins", "2026-10-22T08:00:00Z"],
      ["Vitamins", "2026-10-23T08:00:00Z"],
      ["Vitamins", "2026-10-24T08:00:00Z"],
      ["Vitamins", "2026-10-25T09:00:00Z"],
    ]);
  });

  // Issue #2112: a display could store a rule whose day never comes, and the next calendar read never answered.
  it("answers for a series whose next day never comes, with or without a COUNT", async () => {
    for (const rrule of [
      "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30",
      "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30;COUNT=5",
    ]) {
      const created = await call(POST, "POST", "/api/v1/events", {
        principal: seed.display,
        body: {
          title: "Never",
          when: { allDay: true, startDate: "2027-12-01", endDate: "2027-12-02" },
          rrule,
          memberIds: [seed.ids.child],
        },
      });
      expect(created.status).toBe(201);
    }
    const titles = async (range: string) => {
      const path = `/api/v1/events?${range}&members=${seed.ids.child}`;
      const response = await call(GET, "GET", path, { principal: seed.child });
      expect(response.status).toBe(200);
      return occurrencesResponseSchema.parse(await response.json()).map((o) => o.title);
    };

    expect(await titles("start=2027-11-29T00:00:00Z&end=2027-12-06T00:00:00Z")).toEqual([
      "Never",
      "Never",
    ]);
    expect(await titles("start=2027-12-27T00:00:00Z&end=2028-01-03T00:00:00Z")).toEqual([]);
  });
});
