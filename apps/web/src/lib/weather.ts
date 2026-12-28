// weather.ts: reading the household's forecast on screen: what each WMO weather code looks like and is called,
// temperatures as the household's units show them, and which hour or day of the forecast an event falls in.

import {
  CloudDrizzleIcon,
  CloudFogIcon,
  CloudHailIcon,
  CloudIcon,
  CloudLightningIcon,
  CloudMoonIcon,
  CloudMoonRainIcon,
  CloudRainIcon,
  CloudSnowIcon,
  CloudSunIcon,
  CloudSunRainIcon,
  CloudyIcon,
  MoonIcon,
  SunIcon,
  type LucideIcon,
} from "lucide-react";
import {
  Temporal,
  type Occurrence,
  type WeatherDay,
  type WeatherForecastResponse,
  type WeatherHour,
} from "@app/shared";

/** The kinds of weather Lantern names, each covering one or more WMO codes (docs/integrations/open-meteo.md). */
export const WEATHER_KINDS = [
  "clear",
  "mainlyClear",
  "partlyCloudy",
  "overcast",
  "fog",
  "drizzle",
  "freezingDrizzle",
  "lightRain",
  "rain",
  "heavyRain",
  "freezingRain",
  "lightSnow",
  "snow",
  "heavySnow",
  "snowGrains",
  "showers",
  "heavyShowers",
  "snowShowers",
  "thunderstorm",
  "hail",
  "unknown",
] as const;

export type WeatherKind = (typeof WEATHER_KINDS)[number];

const KINDS: Readonly<Record<number, WeatherKind>> = {
  0: "clear",
  1: "mainlyClear",
  2: "partlyCloudy",
  3: "overcast",
  45: "fog",
  48: "fog",
  51: "drizzle",
  53: "drizzle",
  55: "drizzle",
  56: "freezingDrizzle",
  57: "freezingDrizzle",
  61: "lightRain",
  63: "rain",
  65: "heavyRain",
  66: "freezingRain",
  67: "freezingRain",
  71: "lightSnow",
  73: "snow",
  75: "heavySnow",
  77: "snowGrains",
  80: "showers",
  81: "showers",
  82: "heavyShowers",
  85: "snowShowers",
  86: "snowShowers",
  95: "thunderstorm",
  96: "hail",
  97: "thunderstorm",
  99: "hail",
};

/**
 * The kind of weather a WMO code describes.
 *
 * @param code - The code from Open-Meteo.
 * @returns Its kind; `unknown` for a code Open-Meteo doesn't document.
 */
export function weatherKind(code: number): WeatherKind {
  return KINDS[code] ?? "unknown";
}

/**
 * The icon for a kind of weather, with a moon in place of the sun at night.
 *
 * @param kind - The kind.
 * @param isDay - Whether it is daylight.
 * @returns A Lucide icon component.
 */
export function weatherIcon(kind: WeatherKind, isDay: boolean): LucideIcon {
  switch (kind) {
    case "clear":
      return isDay ? SunIcon : MoonIcon;
    case "mainlyClear":
    case "partlyCloudy":
      return isDay ? CloudSunIcon : CloudMoonIcon;
    case "overcast":
      return CloudyIcon;
    case "fog":
      return CloudFogIcon;
    case "drizzle":
    case "freezingDrizzle":
      return CloudDrizzleIcon;
    case "lightRain":
    case "rain":
    case "heavyRain":
    case "freezingRain":
      return CloudRainIcon;
    case "showers":
    case "heavyShowers":
      return isDay ? CloudSunRainIcon : CloudMoonRainIcon;
    case "lightSnow":
    case "snow":
    case "heavySnow":
    case "snowGrains":
    case "snowShowers":
      return CloudSnowIcon;
    case "thunderstorm":
      return CloudLightningIcon;
    case "hail":
      return CloudHailIcon;
    case "unknown":
      return CloudIcon;
  }
}

/**
 * A temperature as the chips and the sheet show it: whole degrees and the degree sign, the unit being the
 * household's (the accessible name carries it in full).
 *
 * @param value - The temperature, in the household's units.
 * @param locale - The household's locale.
 * @returns For example "9°" or "-3°".
 */
export function degrees(value: number, locale: string): string {
  // `|| 0` turns the -0 that rounding -0.4 gives into 0, so the screen never says "-0°".
  return `${new Intl.NumberFormat(locale).format(Math.round(value) || 0)}°`;
}

/**
 * A temperature with its unit, for accessible names and the sheet's caption.
 *
 * @param value - The temperature.
 * @param units - The household's units: Celsius for metric, Fahrenheit for imperial.
 * @param locale - The household's locale.
 * @returns For example "9°C".
 */
export function temperature(value: number, units: "metric" | "imperial", locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: units === "metric" ? "celsius" : "fahrenheit",
    unitDisplay: "narrow",
  }).format(Math.round(value) || 0);
}

/** The forecast for an event: the hour of a timed event's start, or the day of an all-day event's first day. */
export type EventForecast =
  | { readonly kind: "hour"; readonly hour: WeatherHour }
  | { readonly kind: "day"; readonly day: WeatherDay };

/**
 * The part of the forecast an event falls in (CAL-3), if it is within the forecast window.
 *
 * @param occurrence - The occurrence.
 * @param forecast - The forecast, as the API sends it.
 * @param timeZone - The household's zone, for an all-day event's day.
 * @returns The hour or the day, or null outside the window or without a forecast.
 */
export function forecastForEvent(
  occurrence: Occurrence,
  forecast: WeatherForecastResponse | undefined,
  timeZone: string,
): EventForecast | null {
  if (forecast?.status !== "ok") return null;
  const { when } = occurrence;
  if (when.allDay) {
    const day = forecast.days.find((candidate) => candidate.date.equals(when.startDate));
    return day === undefined ? null : { kind: "day", day };
  }
  const start = when.start.epochMilliseconds;
  const hour = forecast.hours.find(
    (candidate) =>
      candidate.at.epochMilliseconds <= start &&
      start < candidate.at.add({ hours: 1 }).epochMilliseconds,
  );
  if (hour !== undefined) return { kind: "hour", hour };
  // A timed event past the hourly window still has its day while the days reach it.
  const date = when.start.toZonedDateTimeISO(timeZone).toPlainDate();
  const day = forecast.days.find((candidate) => candidate.date.equals(date));
  return day === undefined ? null : { kind: "day", day };
}

/**
 * The days the forecast sheet shows: today and the four after it.
 *
 * @param days - The forecast's days.
 * @param today - Today in the household's zone.
 * @returns Up to five days from today.
 */
export function sheetDays(days: readonly WeatherDay[], today: Temporal.PlainDate): WeatherDay[] {
  return days.filter((day) => Temporal.PlainDate.compare(day.date, today) >= 0).slice(0, 5);
}
