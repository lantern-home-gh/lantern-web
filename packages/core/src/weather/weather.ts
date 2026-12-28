// weather.ts: the household's weather.

// The worker refreshes a cached forecast for the household location from Open-Meteo while an admin has weather on, and
// every read comes from that cache, so no request waits on the service and a forecast outlasts an outage
// (docs/decisions/187-weather.md).

import {
  Temporal,
  nowInstant,
  forecastSchema,
  type Forecast,
  type WeatherCurrentResponse,
  type WeatherForecastResponse,
  type WeatherNow,
} from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { UnavailableError } from "../errors";
import { Prisma, type WeatherForecast } from "../generated/prisma/client";
import { parseHouseholdSettings } from "../household/household";
import {
  fetchForecast,
  type ForecastOptions,
  type ForecastPlace,
} from "../integrations/open-meteo/forecast";
import type { Logger } from "../logger";

/**
 * Minutes between fetches while they succeed. Open-Meteo's models update hourly at best (several only every 3 to 6
 * hours), so twice an hour keeps the forecast current; 48 calls a day is far inside its fair-use limits.
 */
export const REFRESH_MINUTES = 30;

/** Minutes before the first retry after a failure; each further failure doubles it, up to {@link MAX_BACKOFF_MINUTES}. */
const FIRST_RETRY_MINUTES = 5;
const MAX_BACKOFF_MINUTES = 6 * 60;

/** A forecast older than this is shown as stale: fetches have been failing for a while. */
export const STALE_AFTER_HOURS = 3;

/** A forecast older than this isn't shown at all: a day-old "now" would mislead more than it helps. */
export const DROP_AFTER_HOURS = 24;

/** The conditions sample stands for "now" for this long; then the current hour's forecast does. */
const CURRENT_FRESH_MINUTES = 60;

export interface RefreshOptions extends ForecastOptions {
  /** The current time; the real one by default. */
  readonly now?: Temporal.Instant;
  readonly logger?: Logger;
}

/** What a refresh did. */
export type RefreshOutcome = "off" | "not_due" | "updated" | "failed";

/**
 * Fetches the forecast if one is due: while weather is on and the household has a location, when there is none for
 * its place, zone, and units, or when the last fetch is {@link REFRESH_MINUTES} old (later while failing). With
 * weather off it forgets the cached forecast, so turning weather off stops every request and leaves nothing behind.
 *
 * @param db - The database.
 * @param options - The fetch, the time, and a logger for failures.
 * @returns What happened.
 * Network calls: Open-Meteo's forecast endpoint, when due. Side effects: writes or deletes the cache row, and
 * publishes a `weather` change notice when what reads return has changed.
 */
export async function refreshDueWeather(
  db: Db,
  options: RefreshOptions = {},
): Promise<RefreshOutcome> {
  const now = options.now ?? nowInstant();
  const household = await db.household.findFirst({ where: { singleton: true } });
  const cached = await db.weatherForecast.findFirst({ where: { singleton: true } });
  const place = household === null ? null : placeOf(household);
  if (place === null) {
    if (cached !== null) {
      await db.$transaction(async (tx) => {
        await tx.weatherForecast.deleteMany({});
        await publishChange(tx, ["weather"]);
      });
    }
    return "off";
  }
  const samePlace = cached !== null && isFor(cached, place);
  if (samePlace && toInstant(cached.nextAttemptAt).epochMilliseconds > now.epochMilliseconds) {
    return "not_due";
  }
  const where = { lat: place.lat, lon: place.lon, timezone: place.timeZone, units: place.units };
  try {
    const forecast = await fetchForecast(place, options);
    const data = {
      ...where,
      forecast: forecastSchema.encode(forecast),
      fetchedAt: fromInstant(now),
      errorCode: null,
      failures: 0,
      nextAttemptAt: fromInstant(now.add({ minutes: REFRESH_MINUTES })),
    };
    await db.$transaction(async (tx) => {
      await tx.weatherForecast.upsert({ where: { singleton: true }, create: data, update: data });
      await publishChange(tx, ["weather"]);
    });
    return "updated";
  } catch (error) {
    if (!(error instanceof UnavailableError)) throw error;
    const errorCode = error.code ?? "weather_unreachable";
    // A forecast for another place is no use here, so a move starts the count again and drops the old one.
    const failures = samePlace ? cached.failures + 1 : 1;
    const wait = Math.min(MAX_BACKOFF_MINUTES, FIRST_RETRY_MINUTES * 2 ** (failures - 1));
    const failed = { errorCode, failures, nextAttemptAt: fromInstant(now.add({ minutes: wait })) };
    await db.$transaction(async (tx) => {
      if (samePlace) {
        await tx.weatherForecast.update({ where: { singleton: true }, data: failed });
      } else {
        const data = { ...where, ...failed, forecast: Prisma.DbNull, fetchedAt: null };
        await tx.weatherForecast.upsert({ where: { singleton: true }, create: data, update: data });
      }
      // Settings → Integrations shows the error, and a dropped forecast leaves the screens.
      await publishChange(tx, ["weather"]);
    });
    options.logger?.warn(
      { code: errorCode, failures, retryInMinutes: wait },
      "Weather refresh failed",
    );
    return "failed";
  }
}

/**
 * The weather for the header: the conditions now, and today's high and low.
 *
 * @param db - The database.
 * @param now - The current time; the real one by default.
 * @returns The conditions, or a status saying why there are none.
 */
export async function getCurrentWeather(
  db: Db,
  now: Temporal.Instant = nowInstant(),
): Promise<WeatherCurrentResponse> {
  const { meta, forecast, timeZone } = await readCache(db, now);
  if (forecast === null) return { ...meta, current: null, today: null };
  const today = now.toZonedDateTimeISO(timeZone).toPlainDate();
  return {
    ...meta,
    current: currentOf(forecast, now),
    today: forecast.days.find((day) => day.date.equals(today)) ?? null,
  };
}

/**
 * The forecast for the sheet and for events: the hours from the current one, and the days from today.
 *
 * @param db - The database.
 * @param now - The current time; the real one by default.
 * @returns The forecast, or a status saying why there is none.
 */
export async function getWeatherForecast(
  db: Db,
  now: Temporal.Instant = nowInstant(),
): Promise<WeatherForecastResponse> {
  const { meta, forecast, timeZone } = await readCache(db, now);
  if (forecast === null) return { ...meta, hours: [], days: [] };
  const today = now.toZonedDateTimeISO(timeZone).toPlainDate();
  return {
    ...meta,
    hours: forecast.hours.filter((hour) => endOf(hour.at) > now.epochMilliseconds),
    days: forecast.days.filter((day) => Temporal.PlainDate.compare(day.date, today) >= 0),
  };
}

type Meta = Pick<WeatherCurrentResponse, "status" | "units" | "fetchedAt" | "stale">;

/**
 * The cached forecast, if it is usable: weather on, a row for the household's place, zone, and units, and fetched
 * within {@link DROP_AFTER_HOURS}.
 *
 * @param db - The database.
 * @param now - The current time.
 * @returns The status and metadata, the forecast or null, and the household's zone.
 */
async function readCache(
  db: Db,
  now: Temporal.Instant,
): Promise<{ meta: Meta; forecast: Forecast | null; timeZone: string }> {
  const household = await db.household.findFirst({ where: { singleton: true } });
  const timeZone = household?.timezone ?? "UTC";
  const units = household?.units ?? "metric";
  const place = household === null ? null : placeOf(household);
  const none = { status: "off", units, fetchedAt: null, stale: false } as const;
  if (place === null) return { meta: none, forecast: null, timeZone };
  const cached = await db.weatherForecast.findFirst({ where: { singleton: true } });
  const parsed = forecastSchema.safeParse(cached?.forecast);
  if (cached === null || !isFor(cached, place) || cached.fetchedAt === null || !parsed.success) {
    return { meta: { ...none, status: "unavailable" }, forecast: null, timeZone };
  }
  const fetchedAt = toInstant(cached.fetchedAt);
  const age = now.since(fetchedAt).total("hours");
  if (age > DROP_AFTER_HOURS) {
    return { meta: { ...none, status: "unavailable", fetchedAt }, forecast: null, timeZone };
  }
  const meta = { status: "ok", units, fetchedAt, stale: age > STALE_AFTER_HOURS } as const;
  return { meta, forecast: parsed.data, timeZone };
}

/**
 * The conditions now: the fetched sample while it is under an hour old, then the forecast for the current hour.
 *
 * @param forecast - The cached forecast.
 * @param now - The current time.
 * @returns The conditions, or null when the forecast has nothing for this hour.
 */
function currentOf(forecast: Forecast, now: Temporal.Instant): WeatherNow | null {
  if (now.since(forecast.current.at).total("minutes") <= CURRENT_FRESH_MINUTES) {
    return forecast.current;
  }
  const hour = forecast.hours.find(
    (candidate) =>
      candidate.at.epochMilliseconds <= now.epochMilliseconds &&
      endOf(candidate.at) > now.epochMilliseconds,
  );
  return hour === undefined
    ? null
    : {
        at: hour.at,
        temperature: hour.temperature,
        apparentTemperature: null,
        code: hour.code,
        isDay: hour.isDay,
      };
}

/**
 * When an hour of the forecast ends.
 *
 * @param start - The hour's start.
 * @returns Its end, in epoch milliseconds.
 */
function endOf(start: Temporal.Instant): number {
  return start.epochMilliseconds + 60 * 60 * 1000;
}

/** The household's columns the weather depends on. */
interface PlaceColumns {
  readonly settings: unknown;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly timezone: string;
  readonly units: "metric" | "imperial";
}

/**
 * Where to forecast for a household, if anywhere.
 *
 * @param household - The household row.
 * @returns The place, or null while weather is off or there is no location.
 */
function placeOf(household: PlaceColumns): ForecastPlace | null {
  if (!parseHouseholdSettings(household.settings).weather) return null;
  if (household.lat === null || household.lon === null) return null;
  return {
    lat: household.lat,
    lon: household.lon,
    timeZone: household.timezone,
    units: household.units,
  };
}

/**
 * Whether a cache row is for a place.
 *
 * @param row - The row.
 * @param place - The household's place.
 * @returns True when the coordinates, zone, and units all match.
 */
function isFor(row: WeatherForecast, place: ForecastPlace): boolean {
  return (
    row.lat === place.lat &&
    row.lon === place.lon &&
    row.timezone === place.timeZone &&
    row.units === place.units
  );
}
