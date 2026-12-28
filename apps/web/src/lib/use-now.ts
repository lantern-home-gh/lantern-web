// use-now.ts: the current time in the household's zone, refreshed as each minute turns, for clocks, the current-time
// line, and the Today button.

"use client";

import { nowInstant, Temporal } from "@app/shared";
import { useEffect, useState } from "react";

const MINUTE_MS = 60_000;

/**
 * The minute an instant falls in, counted from the epoch.
 *
 * Minutes are counted on the epoch, which is UTC's: every zone in use today is a whole number of minutes off UTC
 * (Nepal's +05:45 too), and a DST change moves the offset by whole minutes, so the epoch's minute turns with the wall
 * clock's in every zone, all year.
 *
 * @param instant - The instant.
 * @returns Its minute.
 */
function minuteOf(instant: Temporal.Instant): number {
  return Math.floor(instant.epochMilliseconds / MINUTE_MS);
}

/**
 * Whether two instants fall in the same minute of the clock, in any zone (see {@link minuteOf}).
 *
 * @param a - One instant.
 * @param b - The other.
 * @returns True for the same minute.
 */
export function sameMinute(a: Temporal.Instant, b: Temporal.Instant): boolean {
  return minuteOf(a) === minuteOf(b);
}

/**
 * How long from an instant until the next minute of the clock turns, in any zone (see {@link minuteOf}). Exactly on a
 * minute, it's the whole next minute.
 *
 * @param now - Now.
 * @returns The wait in milliseconds, from 1 to 60,000.
 */
export function msToNextMinute(now: Temporal.Instant): number {
  return (minuteOf(now) + 1) * MINUTE_MS - now.epochMilliseconds;
}

/**
 * Now, in a zone, refreshed as each minute turns on the clock rather than a minute after the screen mounted, so a
 * clock, the midnight rollover, and night mode change when the minute does, not up to 59 seconds later. A tab coming
 * back into view refreshes at once, since a hidden tab's timers are slowed and may have missed minutes. When the zone
 * changes (the household loads after the screen, which starts on UTC), the same instant is shown in the new zone at
 * once rather than at the next tick, so a screen that groups by the day, such as To-dos, never shows a minute of UTC's
 * day.
 *
 * @param timeZone - The household zone.
 * @returns Now, to the minute: the value only changes when the minute does.
 * Side effects: a timer for the next minute, and a `visibilitychange` listener on the document.
 */
export function useNow(timeZone: string): Temporal.ZonedDateTime {
  const [now, setNow] = useState(() => nowInstant().toZonedDateTimeISO(timeZone));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Each tick sets the next from the clock it reads, so a timer that fires late never lets the error build up as an
    // interval's would, and one that fires a few milliseconds early only adds a tick just after the minute. A tick in
    // the minute already shown keeps the same value, so the one run on mount (catching a minute that turned since the
    // first render) and the one on showing the tab re-render nothing when nothing changed.
    const tick = () => {
      const instant = nowInstant();
      setNow((shown) =>
        sameMinute(shown.toInstant(), instant) ? shown : instant.toZonedDateTimeISO(timeZone),
      );
      clearTimeout(timer);
      timer = setTimeout(tick, msToNextMinute(instant));
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") tick();
    };
    tick();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [timeZone]);
  return now.timeZoneId === timeZone ? now : now.withTimeZone(timeZone);
}
