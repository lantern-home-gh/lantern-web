// weather.ts: the household's weather (SPEC Section 8.3) on the wire, and as the server caches it: Open-Meteo's
// forecast for the household location, normalised to instants, plain dates, and the household's units.

import * as z from "zod";
import { instantSchema, plainDateSchema } from "../temporal";

/**
 * The conditions now: the 15-minute sample Open-Meteo reported at the last fetch, or, once that is over an hour old,
 * the forecast for the current hour.
 */
export const weatherNowSchema = z.object({
  at: instantSchema,
  /** In the household's units: °C for metric, °F for imperial. */
  temperature: z.number(),
  /** "Feels like"; absent when the conditions come from the hourly forecast. */
  apparentTemperature: z.number().nullable(),
  /** A WMO weather interpretation code (docs/integrations/open-meteo.md). */
  code: z.int(),
  isDay: z.boolean(),
});

/** One hour of the forecast, from its start. */
export const weatherHourSchema = z.object({
  at: instantSchema,
  temperature: z.number(),
  /** Percent; null where the model has none. */
  precipitationChance: z.int().min(0).max(100).nullable(),
  code: z.int(),
  isDay: z.boolean(),
});

/** One day of the forecast, in the household's calendar. */
export const weatherDaySchema = z.object({
  date: plainDateSchema,
  code: z.int(),
  high: z.number(),
  low: z.number(),
  precipitationChance: z.int().min(0).max(100).nullable(),
  /** Null on days without one (polar summer and winter). */
  sunrise: instantSchema.nullable(),
  sunset: instantSchema.nullable(),
});

/** A whole forecast, as the worker caches it: the conditions at the fetch, then the hours and days ahead. */
export const forecastSchema = z.object({
  current: weatherNowSchema,
  hours: z.array(weatherHourSchema),
  days: z.array(weatherDaySchema),
});

/** Why the last fetch failed: Open-Meteo didn't answer, answered an error, or answered something that isn't a forecast. */
export const WEATHER_ERROR_CODES = [
  "weather_unreachable",
  "weather_refused",
  "weather_unreadable",
] as const;

export const weatherErrorCodeSchema = z.enum(WEATHER_ERROR_CODES);

/**
 * Whether there is weather to show: `off` while the household's switch is off or it has no location, `unavailable`
 * while it is on but nothing usable is cached (before the first fetch, or after a day of failures), `ok` otherwise.
 */
export const WEATHER_STATUSES = ["off", "unavailable", "ok"] as const;

const weatherMetaSchema = z.object({
  status: z.enum(WEATHER_STATUSES),
  units: z.enum(["metric", "imperial"]),
  /** When the cached forecast was fetched; null without one. */
  fetchedAt: instantSchema.nullable(),
  /** Whether the forecast is older than it should be because fetches are failing; screens say how old it is. */
  stale: z.boolean(),
});

/** GET /weather/current: for the header. */
export const weatherCurrentResponseSchema = weatherMetaSchema.extend({
  current: weatherNowSchema.nullable(),
  /** Today's day of the forecast, for the high and low. */
  today: weatherDaySchema.nullable(),
});

/** GET /weather/forecast: the hours from the current one, and the days from today, for the sheet and events. */
export const weatherForecastResponseSchema = weatherMetaSchema.extend({
  hours: z.array(weatherHourSchema),
  days: z.array(weatherDaySchema),
});

export type WeatherNow = z.infer<typeof weatherNowSchema>;
export type WeatherHour = z.infer<typeof weatherHourSchema>;
export type WeatherDay = z.infer<typeof weatherDaySchema>;
export type Forecast = z.infer<typeof forecastSchema>;
export type WeatherStatus = (typeof WEATHER_STATUSES)[number];
export type WeatherErrorCode = (typeof WEATHER_ERROR_CODES)[number];
export type WeatherCurrentResponse = z.infer<typeof weatherCurrentResponseSchema>;
export type WeatherForecastResponse = z.infer<typeof weatherForecastResponseSchema>;
