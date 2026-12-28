// event-weather.tsx: the forecast on an event's detail (SPEC Section 8.4): the household location's forecast for the
// hour a timed event starts, or for the day of an all-day event, while it is within the forecast window.

// The event's own location is never looked up.
"use client";

import type { Occurrence } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useWeatherForecast } from "@/lib/queries";
import { WeatherIcon } from "@/components/weather-icon";
import { degrees, forecastForEvent, weatherKind } from "@/lib/weather";
import { useWeatherCondition } from "./condition";

/**
 * The detail's forecast row, as a term and its description; nothing outside the window or with weather off.
 *
 * @param props - The event.
 * @param props.occurrence - The occurrence shown.
 * @param props.timeZone - The household's zone, for an all-day event's day.
 */
export function EventWeather({
  occurrence,
  timeZone,
}: {
  readonly occurrence: Occurrence;
  readonly timeZone: string;
}) {
  const t = useTranslations("app.weather.event");
  const locale = useLocale();
  const forecast = useWeatherForecast();
  const condition = useWeatherCondition();
  const match = forecastForEvent(occurrence, forecast.data, timeZone);
  if (match === null) return null;
  const { code, isDay, chance, summary } =
    match.kind === "hour"
      ? {
          code: match.hour.code,
          isDay: match.hour.isDay,
          chance: match.hour.precipitationChance,
          summary: t("hour", { temperature: degrees(match.hour.temperature, locale) }),
        }
      : {
          code: match.day.code,
          isDay: true,
          chance: match.day.precipitationChance,
          summary: t("day", {
            high: degrees(match.day.high, locale),
            low: degrees(match.day.low, locale),
          }),
        };
  const kind = weatherKind(code);
  const parts = [summary, condition(kind)];
  if (chance !== null && chance > 0) parts.push(t("rain", { chance }));
  return (
    <div>
      <dt className="text-caption text-text-muted">{t("label")}</dt>
      <dd className="flex items-center gap-2" data-testid="event-weather">
        <WeatherIcon kind={kind} isDay={isDay} className="size-5 shrink-0" />
        <span>{parts.join(" · ")}</span>
      </dd>
    </div>
  );
}
