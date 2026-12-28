// forecast.ts: Open-Meteo's forecast for the household location, fetched by the worker's refresh-weather job and by
// nothing else.

// It asks for Unix times, which Open-Meteo recommends for hours that are right across a clock change, and turns the
// answer into Lantern's Forecast (docs/integrations/open-meteo.md).

import { Temporal, type Forecast, type WeatherDay, type WeatherHour } from "@app/shared";
import * as z from "zod";
import { UnavailableError } from "../../errors";

/** The endpoint, verified 2026-10-19 (docs/integrations/open-meteo.md). */
export const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

/** Days of forecast to ask for: Open-Meteo's default, and the window events show the weather in. */
export const FORECAST_DAYS = 7;

/** How long one fetch may take before it counts as unreachable. */
const TIMEOUT_MS = 10_000;

/** Where and how to forecast. */
export interface ForecastPlace {
  readonly lat: number;
  readonly lon: number;
  /** The household's zone: Open-Meteo cuts the days at its midnight. */
  readonly timeZone: string;
  readonly units: "metric" | "imperial";
}

export interface ForecastOptions {
  /** The fetch to use; tests pass a fake. */
  readonly fetch?: typeof fetch;
}

const CURRENT = ["temperature_2m", "apparent_temperature", "weather_code", "is_day"];
const HOURLY = ["temperature_2m", "precipitation_probability", "weather_code", "is_day"];
const DAILY = [
  "weather_code",
  "temperature_2m_max",
  "temperature_2m_min",
  "precipitation_probability_max",
  "sunrise",
  "sunset",
];

// A model can lack a value for a time step, which Open-Meteo sends as null.
const series = z.array(z.number().nullable());

// The fields Lantern reads; times are Unix seconds.
const responseSchema = z.object({
  current: z.object({
    time: z.number(),
    temperature_2m: z.number(),
    apparent_temperature: z.number().nullable(),
    weather_code: z.number(),
    is_day: z.number(),
  }),
  hourly: z.object({
    time: z.array(z.number()),
    temperature_2m: series,
    precipitation_probability: series,
    weather_code: series,
    is_day: series,
  }),
  daily: z.object({
    time: z.array(z.number()),
    weather_code: series,
    temperature_2m_max: series,
    temperature_2m_min: series,
    precipitation_probability_max: series,
    sunrise: series,
    sunset: series,
  }),
});

type Response = z.infer<typeof responseSchema>;

/**
 * Fetches the forecast for a place. Network call: one GET to the forecast endpoint with the coordinates, the zone,
 * the units, and the variables; no key and nothing else about the household.
 *
 * @param place - The coordinates, zone, and units.
 * @param options - The fetch.
 * @returns The conditions now, the hourly forecast, and the daily forecast for {@link FORECAST_DAYS} days.
 * @throws UnavailableError, with one of `WEATHER_ERROR_CODES` (`@app/shared`) as its code, when Open-Meteo can't be
 *   reached, answers an error, or answers something that isn't a forecast.
 */
export async function fetchForecast(
  place: ForecastPlace,
  options: ForecastOptions = {},
): Promise<Forecast> {
  const url = new URL(FORECAST_URL);
  url.searchParams.set("latitude", String(place.lat));
  url.searchParams.set("longitude", String(place.lon));
  url.searchParams.set("current", CURRENT.join(","));
  url.searchParams.set("hourly", HOURLY.join(","));
  url.searchParams.set("daily", DAILY.join(","));
  url.searchParams.set("timezone", place.timeZone);
  url.searchParams.set("timeformat", "unixtime");
  url.searchParams.set("forecast_days", String(FORECAST_DAYS));
  if (place.units === "imperial") url.searchParams.set("temperature_unit", "fahrenheit");
  const doFetch = options.fetch ?? fetch;
  let response: globalThis.Response;
  try {
    response = await doFetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new UnavailableError("The weather service can't be reached.", "weather_unreachable");
  }
  if (!response.ok) {
    throw new UnavailableError(
      `The weather service answered ${String(response.status)}.`,
      "weather_refused",
    );
  }
  const parsed = responseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    throw new UnavailableError(
      "The weather service answered something unexpected.",
      "weather_unreadable",
    );
  }
  return toForecast(parsed.data, place.timeZone);
}

/**
 * Open-Meteo's answer as Lantern keeps it. Hours and days a model left without a value are left out.
 *
 * @param data - The parsed answer.
 * @param timeZone - The zone the days were cut in; each day's time is its midnight there.
 * @returns The forecast.
 */
function toForecast(data: Response, timeZone: string): Forecast {
  const hours: WeatherHour[] = [];
  data.hourly.time.forEach((time, index) => {
    const temperature = data.hourly.temperature_2m[index];
    const code = data.hourly.weather_code[index];
    if (temperature == null || code == null) return;
    hours.push({
      at: instantOf(time),
      temperature,
      precipitationChance: percent(data.hourly.precipitation_probability[index]),
      code,
      isDay: data.hourly.is_day[index] === 1,
    });
  });
  const days: WeatherDay[] = [];
  data.daily.time.forEach((time, index) => {
    const high = data.daily.temperature_2m_max[index];
    const low = data.daily.temperature_2m_min[index];
    const code = data.daily.weather_code[index];
    if (high == null || low == null || code == null) return;
    const sunrise = data.daily.sunrise[index];
    const sunset = data.daily.sunset[index];
    days.push({
      // Each day's time is its midnight in the zone asked for, so the date is that instant's date there.
      date: instantOf(time).toZonedDateTimeISO(timeZone).toPlainDate(),
      code,
      high,
      low,
      precipitationChance: percent(data.daily.precipitation_probability_max[index]),
      sunrise: sunrise == null ? null : instantOf(sunrise),
      sunset: sunset == null ? null : instantOf(sunset),
    });
  });
  return {
    current: {
      at: instantOf(data.current.time),
      temperature: data.current.temperature_2m,
      apparentTemperature: data.current.apparent_temperature,
      code: data.current.weather_code,
      isDay: data.current.is_day === 1,
    },
    hours,
    days,
  };
}

/**
 * A Unix time as an instant.
 *
 * @param seconds - Seconds since the epoch.
 * @returns The instant.
 */
function instantOf(seconds: number): Temporal.Instant {
  return Temporal.Instant.fromEpochMilliseconds(seconds * 1000);
}

/**
 * A chance of rain as a whole percentage.
 *
 * @param value - Open-Meteo's value, or null.
 * @returns The percentage, clamped to 0–100, or null.
 */
function percent(value: number | null | undefined): number | null {
  return value == null ? null : Math.min(100, Math.max(0, Math.round(value)));
}
