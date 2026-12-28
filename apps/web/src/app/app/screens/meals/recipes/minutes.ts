// minutes.ts: a recipe's times as a cook reads them: "35 min", "1 h", "1 h 35 min", in the page's words.
"use client";

import { useTranslations } from "next-intl";

/**
 * A formatter for durations in minutes.
 *
 * @returns A function from minutes to the text.
 */
export function useFormatMinutes(): (minutes: number) => string {
  const t = useTranslations("app.recipes.duration");
  return (minutes) => {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) return t("minutes", { minutes: rest });
    if (rest === 0) return t("hours", { hours });
    return t("hoursMinutes", { hours, minutes: rest });
  };
}
