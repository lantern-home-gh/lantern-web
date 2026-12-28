// holidays.int.test.ts: holiday calendars through the API: the countries and regions for the picker (401 without
// credentials, 422 for an unknown country).

// POST /calendars/holidays for admins only, refusing a country or region date-holidays doesn't know; the holidays
// appearing in GET /events, following the calendar's visibility, and leaving with it; and nothing to edit behind them.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import {
  calendarSchema,
  holidayPlacesResponseSchema,
  occurrencesResponseSchema,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as COUNTRIES } from "../holidays/countries/route";
import { GET as REGIONS } from "../holidays/countries/[country]/regions/route";
import { GET as EVENTS } from "../events/route";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { DELETE, PATCH } from "./[id]/route";
import { POST } from "./holidays/route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;
let id = "";

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

const body = { name: "Scottish holidays", color: "sky", country: "gb", region: "sct" };

const novemberTitles = async () =>
  occurrencesResponseSchema
    .parse(
      await (
        await call(
          EVENTS,
          "GET",
          "/api/v1/events?start=2032-11-01T00:00:00Z&end=2032-12-01T00:00:00Z",
          { principal: seed.display },
        )
      ).json(),
    )
    .filter((occurrence) => occurrence.source === "holiday")
    .map((occurrence) => occurrence.title);

describe("the holiday picker's places", () => {
  it("lists the countries and a country's regions to anyone in the household", async () => {
    expect((await call(COUNTRIES, "GET", "/api/v1/holidays/countries")).status).toBe(401);
    const countries = holidayPlacesResponseSchema.parse(
      await (
        await call(COUNTRIES, "GET", "/api/v1/holidays/countries", { principal: seed.display })
      ).json(),
    );
    expect(countries.length).toBeGreaterThan(100);
    expect(countries.find((country) => country.code === "GB")?.name).toBe("United Kingdom");
    const regions = holidayPlacesResponseSchema.parse(
      await (
        await call(REGIONS, "GET", "/api/v1/holidays/countries/gb/regions", {
          principal: seed.adult,
          params: { country: "gb" },
        })
      ).json(),
    );
    expect(regions.map((region) => region.code)).toContain("SCT");
    const unknown = await call(REGIONS, "GET", "/api/v1/holidays/countries/zz/regions", {
      principal: seed.adult,
      params: { country: "zz" },
    });
    expect(unknown.status).toBe(422);
  });
});

describe("POST /api/v1/calendars/holidays", () => {
  it("is for admins only, and refuses a place date-holidays doesn't know", async () => {
    for (const principal of [seed.adult, seed.child, seed.display]) {
      expect(
        (await call(POST, "POST", "/api/v1/calendars/holidays", { principal, body })).status,
      ).toBe(403);
    }
    for (const [place, code] of [
      [{ country: "ZZ" }, "unknown_country"],
      [{ region: "XYZ" }, "unknown_region"],
    ] as const) {
      const refused = await call(POST, "POST", "/api/v1/calendars/holidays", {
        principal: seed.admin,
        body: { ...body, ...place },
      });
      expect(refused.status).toBe(422);
      expect(await refused.json()).toMatchObject({ code });
    }
  });

  it("adds the calendar, whose holidays show in the events until it's hidden or deleted", async () => {
    const created = await call(POST, "POST", "/api/v1/calendars/holidays", {
      principal: seed.admin,
      body,
    });
    expect(created.status).toBe(201);
    const calendar = calendarSchema.parse(await created.json());
    id = calendar.id;
    expect(calendar).toMatchObject({
      kind: "holiday",
      name: "Scottish holidays",
      holiday: { country: "GB", region: "SCT", observances: false },
    });
    expect(await novemberTitles()).toEqual(["St Andrew’s Day"]);

    await call(PATCH, "PATCH", `/api/v1/calendars/${id}`, {
      principal: seed.admin,
      params: { id },
      body: { visible: false },
    });
    expect(await novemberTitles()).toEqual([]);

    await call(PATCH, "PATCH", `/api/v1/calendars/${id}`, {
      principal: seed.admin,
      params: { id },
      body: { visible: true },
    });
    const removed = await call(DELETE, "DELETE", `/api/v1/calendars/${id}`, {
      principal: seed.admin,
      params: { id },
    });
    expect(removed.status).toBe(204);
    expect(await novemberTitles()).toEqual([]);
  });
});
