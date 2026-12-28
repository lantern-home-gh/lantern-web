// day-grid.tsx: shadcn's month grid as Lantern's pickers use it: Temporal dates in and out, in the household's language
// and week, loaded when it first shows.
"use client";

import { Temporal } from "@app/shared";
import dynamic from "next/dynamic";

// The month grid (react-day-picker, with date-fns) loads when a popover first opens, so a screen's first load carries
// no date picker (SPEC Section 12: a display's first load stays under 400 KB).
const Calendar = dynamic(
  () => import("@/components/ui/calendar").then((module) => module.Calendar),
  {
    ssr: false,
  },
);

export interface DayGridProps {
  /** The chosen day, whose month the grid opens on; null opens on this month. */
  readonly selected: Temporal.PlainDate | null;
  readonly onSelect: (day: Temporal.PlainDate) => void;
  /** The household's first day of the week: 0 Sunday to 6 Saturday. */
  readonly weekStart: number;
  readonly locale: string;
}

/** The month grid, one day chosen at a time; pressing the chosen day again changes nothing. */
export function DayGrid({ selected, onSelect, weekStart, locale }: DayGridProps) {
  const caption = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
  return (
    <Calendar
      mode="single"
      selected={selected === null ? undefined : toCalendarDate(selected)}
      defaultMonth={selected === null ? undefined : toCalendarDate(selected)}
      weekStartsOn={weekStart as 0 | 1 | 2 | 3 | 4 | 5 | 6}
      formatters={{
        formatCaption: (month) => caption.format(month),
        formatWeekdayName: (day) => weekday.format(day),
      }}
      onSelect={(date) => {
        if (date !== undefined) onSelect(fromCalendarDate(date));
      }}
    />
  );
}

/**
 * The `Date` react-day-picker expects: local midnight of the day, so its own local getters read the same date back.
 *
 * @param day - The date.
 * @returns A `Date` at local midnight.
 */
function toCalendarDate(day: Temporal.PlainDate): Date {
  // eslint-disable-next-line no-restricted-syntax -- react-day-picker speaks Date; no arithmetic happens here.
  return new Date(day.year, day.month - 1, day.day);
}

/**
 * The date react-day-picker picked, read with the same local getters it used.
 *
 * @param date - The picked `Date`, at local midnight.
 * @returns The date.
 */
function fromCalendarDate(date: Date): Temporal.PlainDate {
  return Temporal.PlainDate.from({
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
  });
}
