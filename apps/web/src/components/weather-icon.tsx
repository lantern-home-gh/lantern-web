// weather-icon.tsx: the icon for a kind of weather, with a moon in place of the sun at night; decorative, so whatever
// shows it names the weather in words.
"use client";

import { createElement } from "react";
import { weatherIcon, type WeatherKind } from "@/lib/weather";

/**
 * The icon. `createElement` with the icon from the table, rather than a component variable in JSX, so the component
 * isn't one React sees created during render.
 *
 * @param props - What to draw.
 * @param props.kind - The kind of weather.
 * @param props.isDay - Whether it is daylight.
 * @param props.className - Size and colour classes.
 */
export function WeatherIcon({
  kind,
  isDay,
  className,
}: {
  readonly kind: WeatherKind;
  readonly isDay: boolean;
  readonly className?: string;
}) {
  return createElement(weatherIcon(kind, isDay), { className, "aria-hidden": true });
}
