// weather.int.test.ts: GET /api/v1/weather/current and /weather/forecast: 401 without credentials; `off` while weather
// is off.

// Once the worker has cached a forecast, `ok` for a display and every member, read from the cache without any request
// to Open-Meteo.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, refreshDueWeather } from "@app/core";
import {
  Temporal,
  nowInstant,
  weatherCurrentResponseSchema,
  weatherForecastResponseSchema,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../members/test-support";
import { GET as CURRENT } from "./current/route";
import { GET as FORECAST } from "./forecast/route";

vi.mock("@/server/principal", () => import("../members/test-support"));

const db = getDb();
let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await db.$disconnect();
});

/**
 * A minimal Open-Meteo answer (the shape of `packages/core/src/integrations/open-meteo/fixtures/`): the conditions at
 * a time, that hour, and that day.
 *
 * @param now - The time to answer for.
 * @returns The JSON body.
 */
function answerAt(now: Temporal.Instant) {
  const hour = Math.floor(now.epochMilliseconds / 3_600_000) * 3600;
  const midnight = now.toZonedDateTimeISO("Europe/London").startOfDay().epochMilliseconds / 1000;
  return {
    current: { time: hour, temperature_2m: 9, apparent_temperature: 7, weather_code: 3, is_day: 1 },
    hourly: {
      time: [hour],
      temperature_2m: [9],
      precipitation_probability: [20],
      weather_code: [3],
      is_day: [1],
    },
    daily: {
      time: [midnight],
      weather_code: [3],
      temperature_2m_max: [12],
      temperature_2m_min: [6],
      precipitation_probability_max: [40],
      sunrise: [midnight + 7 * 3600],
      sunset: [midnight + 18 * 3600],
    },
  };
}

const current = async (principal: Seed["admin"]) =>
  weatherCurrentResponseSchema.parse(
    await (await call(CURRENT, "GET", "/api/v1/weather/current", { principal })).json(),
  );

describe("/api/v1/weather", () => {
  it("answers 401 without credentials", async () => {
    expect((await call(CURRENT, "GET", "/api/v1/weather/current")).status).toBe(401);
    expect((await call(FORECAST, "GET", "/api/v1/weather/forecast")).status).toBe(401);
  });

  it("is off until an admin turns weather on", async () => {
    expect(await current(seed.display)).toMatchObject({ status: "off", current: null });
  });

  it("serves the worker's cached forecast to displays and members, without fetching", async () => {
    await db.household.updateMany({
      data: { lat: 51.4545, lon: -2.5879, timezone: "Europe/London", settings: { weather: true } },
    });
    const now = nowInstant();
    await refreshDueWeather(db, {
      now,
      fetch: () => Promise.resolve(new Response(JSON.stringify(answerAt(now)))),
    });
    const network = vi.spyOn(globalThis, "fetch");
    for (const principal of [seed.display, seed.child, seed.admin]) {
      expect(await current(principal)).toMatchObject({
        status: "ok",
        units: "metric",
        stale: false,
        current: { temperature: 9, code: 3 },
        today: { high: 12, low: 6 },
      });
    }
    const forecast = weatherForecastResponseSchema.parse(
      await (
        await call(FORECAST, "GET", "/api/v1/weather/forecast", { principal: seed.display })
      ).json(),
    );
    expect(forecast.status).toBe("ok");
    expect(forecast.fetchedAt?.epochMilliseconds).toBe(now.epochMilliseconds);
    expect(network).not.toHaveBeenCalled();
  });
});
