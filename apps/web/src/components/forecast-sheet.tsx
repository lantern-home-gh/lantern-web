// forecast-sheet.tsx: the 5-day forecast behind the header's weather chip (SPEC Section 8.3): each day's condition,
// high and low, and chance of rain, then today's sunrise and sunset and the credit Open-Meteo's licence asks for.

// The caller formats every value, so the sheet only lays them out.
"use client";

import { SunriseIcon, SunsetIcon } from "lucide-react";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { WeatherIcon } from "@/components/weather-icon";
import type { WeatherKind } from "@/lib/weather";

/** One day's row, formatted. */
export interface ForecastSheetDay {
  readonly key: string;
  /** "Today", or the weekday. */
  readonly name: string;
  readonly kind: WeatherKind;
  /** The condition, such as "Light rain". */
  readonly condition: string;
  readonly high: string;
  readonly low: string;
  /** Such as "60% rain"; null when the model has none. */
  readonly rain: string | null;
}

export interface ForecastSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  /** Where the forecast is for, and how old it is when stale. */
  readonly description: string;
  readonly days: readonly ForecastSheetDay[];
  /** Today's sunrise and sunset, such as "Sunrise 07:41"; null on days without them. */
  readonly sunrise: string | null;
  readonly sunset: string | null;
  readonly credit: string;
}

/** The sheet: a centred card on wide screens and the display, a drawer on phones. */
export function ForecastSheet({
  open,
  onOpenChange,
  title,
  description,
  days,
  sunrise,
  sunset,
  credit,
}: ForecastSheetProps) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} className="sm:max-w-md">
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle className="text-title">{title}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className="flex flex-col gap-4">
        <ul className="flex flex-col divide-y text-body">
          {days.map((day) => (
            <li key={day.key} className="grid grid-cols-[1fr_auto_auto] items-center gap-4 py-2">
              <span className="flex min-w-0 flex-col">
                <span className="font-semibold">{day.name}</span>
                <span className="truncate text-caption text-text-muted">
                  {day.rain === null ? day.condition : `${day.condition} · ${day.rain}`}
                </span>
              </span>
              <WeatherIcon kind={day.kind} isDay className="size-6" />
              <span className="tabular-nums">
                <span className="font-semibold">{day.high}</span>{" "}
                <span className="text-text-muted">{day.low}</span>
              </span>
            </li>
          ))}
        </ul>
        {(sunrise !== null || sunset !== null) && (
          <p className="flex flex-wrap gap-x-6 gap-y-1 text-body text-text-muted">
            {sunrise !== null && (
              <span className="flex items-center gap-2">
                <SunriseIcon aria-hidden className="size-5" />
                {sunrise}
              </span>
            )}
            {sunset !== null && (
              <span className="flex items-center gap-2">
                <SunsetIcon aria-hidden className="size-5" />
                {sunset}
              </span>
            )}
          </p>
        )}
        <p className="text-caption text-text-muted">{credit}</p>
      </ResponsiveDialogBody>
    </ResponsiveDialog>
  );
}
