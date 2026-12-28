// use-household-theme.ts: keeps the household's default theme, accent, and hemisphere on <html> while the app or a
// display runs, so a change in Settings reaches every screen through the household query.

// The accent everywhere, the theme wherever the device has no choice of its own. And it turns the seasonal theme over
// at midnight, without a reload.
"use client";

import { Temporal } from "@app/shared";
import { useEffect } from "react";
import { useHousehold } from "@/lib/queries";
import { applyTheme, readThemeMode, setAccent, setHemisphere, setThemeDefault } from "./theme";

/**
 * Milliseconds from now until a second past this device's next midnight.
 *
 * @returns The wait.
 */
function untilMidnight(): number {
  const now = Temporal.Now.zonedDateTimeISO();
  const next = now
    .toPlainDate()
    .add({ days: 1 })
    .toZonedDateTime(now.timeZoneId)
    .add({ seconds: 1 });
  return next.epochMilliseconds - now.epochMilliseconds;
}

/** Applies the household's default theme, its accent, and its hemisphere whenever they change. */
export function useHouseholdTheme(): void {
  const household = useHousehold().data;
  const theme = household?.settings.theme;
  const accent = household?.settings.accent;
  const location = household?.location;
  const southern = location === undefined ? undefined : (location?.lat ?? 0) < 0;
  useEffect(() => {
    if (theme !== undefined) setThemeDefault(theme);
  }, [theme]);
  useEffect(() => {
    if (accent !== undefined) setAccent(accent);
  }, [accent]);
  useEffect(() => {
    if (southern !== undefined) setHemisphere(southern);
  }, [southern]);
  // A new month can bring a new season; re-applying at every midnight is cheap and covers it (THM-4).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        applyTheme(readThemeMode());
        schedule();
      }, untilMidnight());
    };
    schedule();
    return () => {
      clearTimeout(timer);
    };
  }, []);
}
