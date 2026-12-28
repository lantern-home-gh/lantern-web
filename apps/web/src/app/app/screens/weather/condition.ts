// condition.ts: the words for each kind of weather, from the messages.
"use client";

import { useTranslations } from "next-intl";
import type { WeatherKind } from "@/lib/weather";

/**
 * Names kinds of weather in the household's language.
 *
 * @returns A function from a kind to its name, such as "Light rain".
 */
export function useWeatherCondition(): (kind: WeatherKind) => string {
  const t = useTranslations("app.weather.conditions");
  return (kind) => t(kind);
}
