// route.int.test.ts: GET /api/v1/places against recorded Open-Meteo answers, never the network: before setup the setup
// token (and only the right one) may search.

// After setup only an admin may, the token no longer counts, and a short query is refused before anything is sent.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";
process.env.APP_SETUP_TOKEN = "places-test-token-not-a-secret";

import { getDb } from "@app/core";
import { placesResponseSchema } from "@app/shared";
import { afterAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { call, seedHousehold, type Seed } from "../members/test-support";

const calls: string[] = [];

vi.mock("@/server/principal", () => import("../members/test-support"));
vi.mock("@/server/geocoding", () => ({
  geocodingFetch: (input: string | URL | Request) => {
    calls.push(String(input instanceof Request ? input.url : input));
    return Promise.resolve(
      Response.json({
        results: [
          {
            id: 2654675,
            name: "Bristol",
            latitude: 51.45523,
            longitude: -2.59665,
            country_code: "GB",
            timezone: "Europe/London",
            country: "United Kingdom",
            admin1: "England",
          },
        ],
      }),
    );
  },
}));

const db = getDb();
let seed: Seed;

afterAll(async () => {
  await db.$disconnect();
});

describe("GET /api/v1/places before setup", () => {
  it("lets the setup token search, and nobody else", async () => {
    expect((await call(GET, "GET", "/api/v1/places?query=Bristol")).status).toBe(401);
    const wrong = await call(GET, "GET", "/api/v1/places?query=Bristol", {
      headers: { "x-setup-token": "not-it" },
    });
    expect(wrong.status).toBe(403);
    expect(calls).toHaveLength(0);

    const right = await call(GET, "GET", "/api/v1/places?query=Bristol", {
      headers: { "x-setup-token": "places-test-token-not-a-secret" },
    });
    expect(right.status).toBe(200);
    expect(placesResponseSchema.parse(await right.json()).places).toEqual([
      {
        id: "2654675",
        name: "Bristol",
        label: "Bristol, England, United Kingdom",
        lat: 51.45523,
        lon: -2.59665,
        timezone: "Europe/London",
        countryCode: "GB",
      },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("name=Bristol");
    expect(calls[0]).toContain("language=en");
  });
});

describe("GET /api/v1/places after setup", () => {
  it("lets an admin search, refuses everyone else and the token, and refuses a short query first", async () => {
    seed = await seedHousehold();
    calls.length = 0;
    const token = await call(GET, "GET", "/api/v1/places?query=Bristol", {
      headers: { "x-setup-token": "places-test-token-not-a-secret" },
    });
    expect(token.status).toBe(403);
    for (const principal of [seed.adult, seed.child, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/places?query=Bristol", { principal })).status).toBe(
        403,
      );
    }
    expect(
      (await call(GET, "GET", "/api/v1/places?query=B", { principal: seed.admin })).status,
    ).toBe(400);
    expect(calls).toHaveLength(0);

    const admin = await call(GET, "GET", "/api/v1/places?query=Bristol", {
      principal: seed.admin,
    });
    expect(admin.status).toBe(200);
    expect(placesResponseSchema.parse(await admin.json()).places).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });
});
