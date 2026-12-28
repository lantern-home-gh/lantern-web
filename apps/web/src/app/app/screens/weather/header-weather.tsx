// header-weather.tsx: the weather in the display's header and the app's top bar (SPEC Section 8.3): the chip with the
// conditions now, and the 5-day forecast sheet it opens. Nothing while weather is off or there is no forecast to show.
"use client";

import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useState } from "react";
import { toDate, toJsDate } from "@/components/calendar/time-grid";
import { ForecastSheet } from "@/components/forecast-sheet";
import { WeatherChip } from "@/components/weather-chip";
import { useCurrentWeather, useHousehold, useWeatherForecast } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { degrees, sheetDays, temperature, weatherKind } from "@/lib/weather";
import { useWeatherCondition } from "./condition";

/**
 * The chip and its sheet.
 *
 * @param props - Placement.
 * @param props.className - Classes for the chip, such as `ml-auto` in the app's top bar.
 */
export function HeaderWeather({ className }: { readonly className?: string }) {
  const t = useTranslations("app.weather");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const household = useHousehold();
  const weather = useCurrentWeather();
  const [open, setOpen] = useState(false);
  // The sheet's days load once it opens; the header needs only the conditions now.
  const forecast = useWeatherForecast(open);
  const condition = useWeatherCondition();
  const today = useNow(timeZone).toPlainDate();
  const now = weather.data?.current;
  if (weather.data?.status !== "ok" || now == null) return null;
  const { units, fetchedAt, stale } = weather.data;
  const kind = weatherKind(now.code);
  const clock = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: household.data?.timeFormat === "h24" ? "h23" : "h12",
    timeZone,
  });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone });
  const asOf = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: household.data?.timeFormat === "h24" ? "h23" : "h12",
    timeZone,
  });
  const days = sheetDays(forecast.data?.days ?? [], today);
  const first = days[0]?.date.equals(today) === true ? days[0] : undefined;
  const place = household.data?.location?.label ?? "";
  return (
    <>
      <WeatherChip
        className={className}
        kind={kind}
        isDay={now.isDay}
        temperature={degrees(now.temperature, locale)}
        label={t("chip", {
          temperature: temperature(now.temperature, units, locale),
          condition: condition(kind),
        })}
        stale={stale}
        onClick={() => {
          setOpen(true);
        }}
      />
      <ForecastSheet
        open={open}
        onOpenChange={setOpen}
        title={t("sheet.title")}
        description={
          stale && fetchedAt !== null
            ? t("sheet.stale", { place, when: asOf.format(toJsDate(fetchedAt)) })
            : place
        }
        days={days.map((day) => ({
          key: day.date.toString(),
          name: day.date.equals(today)
            ? t("sheet.today")
            : weekday.format(toDate(day.date, timeZone)),
          kind: weatherKind(day.code),
          condition: condition(weatherKind(day.code)),
          high: degrees(day.high, locale),
          low: degrees(day.low, locale),
          rain:
            day.precipitationChance === null
              ? null
              : t("sheet.rain", { chance: day.precipitationChance }),
        }))}
        sunrise={
          first?.sunrise == null
            ? null
            : t("sheet.sunrise", { time: clock.format(toJsDate(first.sunrise)) })
        }
        sunset={
          first?.sunset == null
            ? null
            : t("sheet.sunset", { time: clock.format(toJsDate(first.sunset)) })
        }
        credit={t("credit")}
      />
    </>
  );
}
