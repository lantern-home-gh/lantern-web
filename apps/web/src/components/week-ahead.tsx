// week-ahead.tsx: the next few days a line each, as Home's agenda card shows them under today (SPEC Section 8.3): the
// day, what's on, and its forecast; and a day's forecast on its own, a high and a low beside its weather's icon.

import { WeatherIcon } from "@/components/weather-icon";
import { cn } from "@/lib/utils";
import type { WeatherKind } from "@/lib/weather";

/** A day's forecast, worded: its kind of weather, its high and low as text, and all of it in words. */
export interface DayForecast {
  readonly kind: WeatherKind;
  readonly high: string;
  readonly low: string;
  /** What a screen reader hears instead of the icon and numbers: "Sunny, high 18°, low 9°". */
  readonly description: string;
}

/**
 * A day's forecast: its weather's icon, then the high and the low, in muted text the size of what's around it.
 *
 * @param props - The forecast.
 * @param props.forecast - The day's forecast, worded.
 * @param props.className - Spacing or size.
 */
export function HighLow({
  forecast,
  className,
}: {
  readonly forecast: DayForecast;
  readonly className?: string;
}) {
  return (
    <span className={cn("flex shrink-0 items-center gap-1 font-bold text-text-muted", className)}>
      <span className="sr-only">{forecast.description}</span>
      <WeatherIcon kind={forecast.kind} isDay className="size-[1.25em]" />
      <span aria-hidden>
        {forecast.high}
        <span className="font-semibold"> / {forecast.low}</span>
      </span>
    </span>
  );
}

/** One line of the week ahead. */
export interface WeekAheadDay {
  /** Its date, as a key. */
  readonly key: string;
  /** Its short name: "Fri". */
  readonly label: string;
  /** What's on, in a line; null for nothing. */
  readonly summary: string | null;
  /** Its forecast while weather is on. */
  readonly forecast?: DayForecast;
}

/**
 * The week ahead under its heading: a line a day, its name aligned with the times above it, what's on or that nothing
 * is, and its forecast.
 *
 * @param props - The heading and the days.
 * @param props.title - The heading: "The week ahead".
 * @param props.days - The days, in order.
 * @param props.nothing - The line for a day with nothing on.
 */
export function WeekAhead({
  title,
  days,
  nothing,
}: {
  readonly title: string;
  readonly days: readonly WeekAheadDay[];
  readonly nothing: string;
}) {
  return (
    <div className="flex flex-col">
      <h3 className="mt-2 mb-1 text-caption font-extrabold tracking-wide text-text-muted uppercase">
        {title}
      </h3>
      <ul className="flex flex-col">
        {days.map((day) => (
          <li
            key={day.key}
            className="flex items-center gap-2 border-t border-border py-1.5 text-body"
          >
            {/* As wide as the times above, so the days line up with them. */}
            <span className="w-16 shrink-0 text-right font-extrabold">{day.label}</span>
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                day.summary === null ? "text-text-muted" : "font-semibold",
              )}
            >
              {day.summary ?? nothing}
            </span>
            {day.forecast !== undefined && <HighLow forecast={day.forecast} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
