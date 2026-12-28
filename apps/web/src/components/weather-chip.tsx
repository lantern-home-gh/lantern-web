// weather-chip.tsx: the weather in a header (SPEC Section 8.3): an icon and the temperature, as a button that opens the
// forecast sheet. The caller words the accessible name, so the condition and unit come from the messages.
"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { WeatherIcon } from "@/components/weather-icon";
import type { WeatherKind } from "@/lib/weather";

export interface WeatherChipProps {
  readonly kind: WeatherKind;
  /** Whether it is daylight, for the sun or the moon. */
  readonly isDay: boolean;
  /** The temperature as shown, such as "9°". */
  readonly temperature: string;
  /** The accessible name, such as "Weather: 9°C, light rain". */
  readonly label: string;
  /** Whether the forecast is old because fetches are failing; the chip fades. */
  readonly stale?: boolean;
  readonly onClick: () => void;
  readonly className?: string;
}

/** The chip: a ghost button with the condition's icon and the temperature. */
export function WeatherChip({
  kind,
  isDay,
  temperature,
  label,
  stale = false,
  onClick,
  className,
}: WeatherChipProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      aria-label={label}
      className={cn("shrink-0 gap-2", className)}
      onClick={onClick}
    >
      {/* Stale fades the icon and mutes the temperature with its token: faded text would fall below contrast. */}
      <WeatherIcon kind={kind} isDay={isDay} className={cn(stale && "opacity-60")} />
      <span className={cn("font-semibold tabular-nums", stale && "text-text-muted")}>
        {temperature}
      </span>
    </Button>
  );
}
