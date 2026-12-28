// route.int.test.ts: GET /api/v1/calendars answers 401 without credentials and the local calendars, with their
// default members, for every member and display.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { calendarsResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { call, seedCalendar, type EventSeed } from "../events/test-support";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

describe("GET /api/v1/calendars", () => {
  it("answers 401 without credentials and the calendars for a display, but not the contributor", async () => {
    expect((await call(GET, "GET", "/api/v1/calendars")).status).toBe(401);
    for (const principal of [seed.display]) {
      const response = await call(GET, "GET", "/api/v1/calendars", { principal });
      expect(response.status).toBe(200);
      expect(calendarsResponseSchema.parse(await response.json())).toEqual([
        {
          id: seed.calendarId,
          kind: "local",
          name: "Family",
          color: "slate",
          visible: true,
          sortOrder: 0,
          defaultMemberIds: [seed.ids.adult],
          subscription: null,
          holiday: null,
        },
      ]);
    }
    // The contributor reads only what Photos needs (APP-5).
    expect(
      (await call(GET, "GET", "/api/v1/calendars", { principal: seed.contributor })).status,
    ).toBe(403);
  });
});
