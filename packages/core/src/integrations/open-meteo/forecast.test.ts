// forecast.test.ts: the Open-Meteo forecast client against responses recorded on 2026-10-19 (fixtures/README.md).

// The request it sends, hours that stay one hour apart through the UK's clock change, days cut at the household's
// midnight, Fahrenheit for imperial households, gaps in a model's data, and a failing service as `unavailable`.

import { readFileSync } from "node:fs";
import { Temporal } from "@app/shared";
import { describe, expect, it, vi } from "vitest";
import { UnavailableError } from "../../errors";
import { FORECAST_URL, fetchForecast, type ForecastPlace } from "./forecast";

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8"));

/**
 * The URL a fake fetch was first called with.
 *
 * @param fake - The fake.
 * @returns The URL.
 */
const requested = (fake: ReturnType<typeof answering>) =>
  new URL((fake.mock.calls[0]?.[0] as URL).toString());

const BRISTOL: ForecastPlace = {
  lat: 51.4545,
  lon: -2.5879,
  timeZone: "Europe/London",
  units: "metric",
};

/**
 * A fetch that answers every request the same way and remembers what it was asked.
 *
 * @param body - The JSON to answer, or a string for an unreadable body.
 * @param status - The status.
 * @returns The fake.
 */
function answering(body: unknown, status = 200) {
  return vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(typeof body === "string" ? body : JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
    ),
  );
}

describe("fetchForecast", () => {
  it("asks for Unix times, the household's zone, and seven days, with no key", async () => {
    const fake = answering(fixture("forecast-bristol.json"));
    await fetchForecast(BRISTOL, { fetch: fake });
    const url = requested(fake);
    expect(`${url.origin}${url.pathname}`).toBe(FORECAST_URL);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      latitude: "51.4545",
      longitude: "-2.5879",
      current: "temperature_2m,apparent_temperature,weather_code,is_day",
      hourly: "temperature_2m,precipitation_probability,weather_code,is_day",
      daily:
        "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset",
      timezone: "Europe/London",
      timeformat: "unixtime",
      forecast_days: "7",
    });
  });

  it("reads the conditions, the hours, and the days", async () => {
    const forecast = await fetchForecast(BRISTOL, {
      fetch: answering(fixture("forecast-bristol.json")),
    });
    expect(forecast.current).toEqual({
      at: Temporal.Instant.from("2026-10-19T01:45:00Z"),
      temperature: 8.7,
      apparentTemperature: 5.6,
      code: 61,
      isDay: false,
    });
    expect(forecast.hours).toHaveLength(168);
    expect(forecast.hours.find((hour) => hour.at.toString() === "2026-10-20T14:00:00Z")).toEqual({
      at: Temporal.Instant.from("2026-10-20T14:00:00Z"),
      temperature: 13,
      precipitationChance: 74,
      code: 0,
      isDay: true,
    });
    expect(forecast.days.map((day) => day.date.toString())).toEqual([
      "2026-10-19",
      "2026-10-20",
      "2026-10-21",
      "2026-10-22",
      "2026-10-23",
      "2026-10-24",
      "2026-10-25",
    ]);
    expect(forecast.days[0]).toEqual({
      date: Temporal.PlainDate.from("2026-10-19"),
      code: 61,
      high: 14,
      low: 8.6,
      precipitationChance: 97,
      sunrise: Temporal.Instant.from("2026-10-19T06:40:59Z"),
      sunset: Temporal.Instant.from("2026-10-19T17:08:50Z"),
    });
  });

  // Open-Meteo's local ISO times skip or repeat an hour at a clock change; Unix times don't, which is why Lantern asks
  // for them. On 25 October 2026 the UK goes from 01:59 BST back to 01:00 GMT.
  it("keeps the hours one hour apart through a clock change", async () => {
    const { hours, days } = await fetchForecast(BRISTOL, {
      fetch: answering(fixture("forecast-bristol.json")),
    });
    const gaps = hours
      .slice(1)
      .map((hour, index) => hour.at.since(hours[index]?.at ?? hour.at).total("minutes"));
    expect(new Set(gaps)).toEqual(new Set([60]));
    const local = hours.map((hour) => hour.at.toZonedDateTimeISO("Europe/London"));
    const oneAm = local.filter(
      (time) => time.toPlainDate().toString() === "2026-10-25" && time.hour === 1,
    );
    expect(oneAm.map((time) => time.offset)).toEqual(["+01:00", "+00:00"]);
    // That day's sunrise is in GMT, an hour earlier on the clock than the day before's in BST.
    expect(days[6]?.sunrise?.toZonedDateTimeISO("Europe/London").toPlainTime().toString()).toBe(
      "06:51:23",
    );
  });

  it("asks for Fahrenheit for an imperial household", async () => {
    const fake = answering(fixture("forecast-new-york-fahrenheit.json"));
    const forecast = await fetchForecast(
      { lat: 40.7128, lon: -74.006, timeZone: "America/New_York", units: "imperial" },
      { fetch: fake },
    );
    expect(requested(fake).searchParams.get("temperature_unit")).toBe("fahrenheit");
    expect(forecast.current.temperature).toBe(48);
    expect(forecast.days[0]?.high).toBe(60.4);
  });

  it("leaves out hours and days a model has no values for", async () => {
    const body = fixture("forecast-bristol.json") as {
      hourly: { temperature_2m: (number | null)[] };
      daily: { weather_code: (number | null)[]; sunrise: (number | null)[] };
    };
    body.hourly.temperature_2m[5] = null;
    body.daily.weather_code[6] = null;
    body.daily.sunrise[0] = null;
    const forecast = await fetchForecast(BRISTOL, { fetch: answering(body) });
    expect(forecast.hours).toHaveLength(167);
    expect(forecast.days).toHaveLength(6);
    expect(forecast.days[0]?.sunrise).toBeNull();
  });

  it("calls an unreachable, failing, or unreadable service unavailable", async () => {
    const refused = answering(
      { error: true, reason: "Latitude must be in range of -90 to 90°." },
      400,
    );
    for (const [fake, code] of [
      [
        vi.fn<typeof fetch>(() => Promise.reject(new TypeError("fetch failed"))),
        "weather_unreachable",
      ],
      [refused, "weather_refused"],
      [answering("<html>busy</html>"), "weather_unreadable"],
      [answering({ hourly: {} }), "weather_unreadable"],
    ] as const) {
      const failure = await fetchForecast(BRISTOL, { fetch: fake }).catch(
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(UnavailableError);
      expect((failure as UnavailableError).code).toBe(code);
    }
  });
});
