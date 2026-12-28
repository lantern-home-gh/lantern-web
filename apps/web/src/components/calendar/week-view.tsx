// week-view.tsx: the week view (SPEC Section 8.4): seven day columns on the time grid, with weekday headers.
"use client";

import type { Temporal, MemberColor, Occurrence } from "@app/shared";
import { DayHeading, TimeGrid } from "./time-grid";

export interface WeekViewProps {
  /** The seven days, first to last. */
  readonly days: readonly Temporal.PlainDate[];
  readonly today: Temporal.PlainDate;
  /** The current time, for the line across today's column; none hides it (the gallery). */
  readonly now?: Temporal.ZonedDateTime;
  readonly occurrences: readonly Occurrence[];
  /** Each member's colour, for the dots on events with several members. */
  readonly memberColors: ReadonlyMap<string, MemberColor>;
  readonly timeZone: string;
  readonly locale: string;
  readonly hourCycle: "h12" | "h24";
  /** The hour the grid scrolls to on first render; earlier hours are reachable by scrolling. */
  readonly startHour?: number;
  /** The last hour shown without scrolling. */
  readonly endHour?: number;
  readonly labels: { readonly allDay: string };
  readonly onSelect?: (occurrence: Occurrence) => void;
  readonly className?: string;
}

/** The week grid. */
export function WeekView({ days, occurrences, today, locale, timeZone, ...grid }: WeekViewProps) {
  return (
    <TimeGrid
      {...grid}
      locale={locale}
      timeZone={timeZone}
      columns={days.map((day) => ({
        key: day.toString(),
        day,
        header: <DayHeading day={day} today={today} locale={locale} timeZone={timeZone} />,
        occurrences,
      }))}
    />
  );
}
