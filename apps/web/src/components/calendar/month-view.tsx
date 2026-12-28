// month-view.tsx: the month and multi-week views (SPEC Section 8.4): week rows of cells with the date number and up to
// three event pills (a dot, the time, the title), bars for events that span days, and "+N more" where a day has more.

// Tapping a date or the more-count opens that day. On a phone, each day is its number and dots, and the chosen day's
// events are listed under the grid.
"use client";

import { Temporal, type MemberColor, type Occurrence } from "@app/shared";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isPendingOccurrence } from "@/lib/offline-writes-events";
import { AgendaDay } from "./agenda";
import { EventBlock } from "./event-block";
import { lanesThatFit, layoutRow, MONTH_LANES, type RowItem } from "./month-layout";
import { toDate, toJsDate } from "./time-grid";

export interface MonthViewProps {
  /** The rows, each seven days; six for a month, two to four for multi-week. */
  readonly weeks: readonly (readonly Temporal.PlainDate[])[];
  /** The month shown, whose days are the only ones in full colour; none for multi-week. */
  readonly month?: Temporal.PlainYearMonth;
  readonly today: Temporal.PlainDate;
  readonly occurrences: readonly Occurrence[];
  /** Each member's colour, for the dots on events with several members. */
  readonly memberColors: ReadonlyMap<string, MemberColor>;
  readonly timeZone: string;
  readonly locale: string;
  readonly hourCycle: "h12" | "h24";
  readonly labels: {
    readonly more: (count: number) => string;
    /** The more-count's accessible name: its own words and the day it opens ("+2 more events on Tuesday, 3 March"). */
    readonly moreOn: (count: number, day: string) => string;
    readonly allDay: string;
    readonly empty: string;
    readonly openDay: string;
  };
  readonly onSelect?: (occurrence: Occurrence) => void;
  /** Called with the day whose number or more-count was tapped (in compact, the chosen day's Open day). */
  readonly onSelectDay?: (day: Temporal.PlainDate) => void;
  /** Numbers and dots with the chosen day listed below, for phones: pills don't fit cells about 50 px wide. */
  readonly compact?: boolean;
  /**
   * Fit the page's height rather than scroll, showing as many lanes as fit (#1332); only where the page gives the
   * month a height of its own, since a month that sizes itself would count its lanes from its own lanes.
   */
  readonly fit?: boolean;
  readonly className?: string;
}

/** The grid. */
export function MonthView({
  weeks,
  month,
  today,
  occurrences,
  memberColors,
  timeZone,
  locale,
  hourCycle,
  labels,
  onSelect,
  onSelectDay,
  compact = false,
  fit = false,
  className,
}: MonthViewProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const lanes = useLanes(boxRef, weeks.length, fit);
  if (compact) {
    return (
      <CompactMonth
        {...{ weeks, month, today, occurrences, memberColors, timeZone, locale, hourCycle }}
        {...{ labels, onSelect, onSelectDay, className }}
      />
    );
  }
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone });
  const longDate = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone,
  });
  const time = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: hourCycle === "h12" ? "h12" : "h23",
    timeZone,
  });
  const first = weeks[0]?.[0];
  if (first === undefined) return null;
  const spans = occurrences.map((occurrence) => ({ occurrence, ...daysOf(occurrence, timeZone) }));
  return (
    <div
      ref={boxRef}
      className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto", className)}
      data-month={month?.toString()}
    >
      <div className="grid grid-cols-7 border-b border-border">
        {weeks[0]?.map((day) => (
          <span
            key={day.toString()}
            className="py-1 text-center text-caption font-semibold tracking-wide text-text-muted uppercase"
          >
            {weekday.format(toDate(day, timeZone))}
          </span>
        ))}
      </div>
      {weeks.map((days) => {
        const start = days[0];
        if (start === undefined) return null;
        const items: RowItem[] = spans.flatMap(({ occurrence, startDate, endDate }) => {
          const from = start.until(startDate, { largestUnit: "days" }).days;
          const to = start.until(endDate, { largestUnit: "days" }).days;
          // All-day items sort before timed ones of the same span; timed ones by their start.
          const order = occurrence.when.allDay ? "" : occurrence.when.start.toString();
          return to <= 0 || from >= 7 ? [] : [{ key: keyOf(occurrence), from, to, order }];
        });
        const { placed, overflow } = layoutRow(items, 7, lanes);
        const byKey = new Map(spans.map((span) => [keyOf(span.occurrence), span.occurrence]));
        return (
          <div
            key={start.toString()}
            className="grid flex-1 grid-cols-7 gap-x-px border-b border-border"
            style={{ gridTemplateRows: `auto repeat(${String(lanes)}, 1.5rem) auto` }}
            data-week={start.toString()}
          >
            {days.map((day, column) => {
              const isToday = day.equals(today);
              const outside = month !== undefined && !month.equals(day.toPlainYearMonth());
              return (
                <div
                  key={day.toString()}
                  className="flex justify-center py-0.5"
                  style={{ gridColumn: column + 1, gridRow: 1 }}
                  data-day={day.toString()}
                >
                  <button
                    type="button"
                    aria-label={longDate.format(toDate(day, timeZone))}
                    aria-current={isToday ? "date" : undefined}
                    className={cn(
                      "flex size-7 items-center justify-center rounded-pill text-caption font-bold tabular-nums",
                      isToday && "bg-primary text-primary-foreground",
                      outside && !isToday && "text-text-muted",
                    )}
                    onClick={() => onSelectDay?.(day)}
                  >
                    {day.day}
                  </button>
                </div>
              );
            })}
            {placed.map((placement) => {
              const occurrence = byKey.get(placement.key);
              if (occurrence === undefined) return null;
              const bar = occurrence.when.allDay || placement.to - placement.from > 1;
              return (
                <div
                  key={placement.key}
                  className="min-w-0 px-0.5"
                  style={{
                    gridColumn: `${String(placement.from + 1)} / ${String(placement.to + 1)}`,
                    gridRow: placement.lane + 2,
                  }}
                  data-pill
                >
                  {bar ? (
                    <EventBlock
                      compact
                      className="h-full"
                      title={occurrence.title}
                      pending={isPendingOccurrence(occurrence)}
                      color={occurrence.color}
                      memberColors={colorsOf(occurrence, memberColors)}
                      onClick={() => onSelect?.(occurrence)}
                    />
                  ) : (
                    <button
                      type="button"
                      className="flex h-full w-full items-center gap-1 rounded-event px-1 text-left text-caption leading-none hover:bg-surface-muted focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-2"
                      onClick={() => onSelect?.(occurrence)}
                    >
                      <span
                        aria-hidden
                        className="size-2 shrink-0 rounded-pill"
                        style={{ backgroundColor: `var(--member-${occurrence.color}-accent)` }}
                      />
                      {!occurrence.when.allDay && (
                        <span className="shrink-0 text-text-muted tabular-nums">
                          {time.format(toJsDate(occurrence.when.start))}
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate font-bold">{occurrence.title}</span>
                    </button>
                  )}
                </div>
              );
            })}
            {overflow.map((count, column) => {
              const day = days[column];
              if (count === 0 || day === undefined) return null;
              return (
                <button
                  key={day.toString()}
                  type="button"
                  // At least 24 px tall, WCAG 2.2's smallest target, as two days' "+N more" can sit side by side.
                  className="min-h-6 self-start justify-self-start rounded-event px-1 py-0.5 text-caption font-semibold text-text-muted hover:bg-surface-muted"
                  style={{ gridColumn: column + 1, gridRow: lanes + 2 }}
                  // The visible "+2 more" says nothing of the day; the name starts with it, so voice control finds it.
                  aria-label={labels.moreOn(count, longDate.format(toDate(day, timeZone)))}
                  onClick={() => onSelectDay?.(day)}
                >
                  {labels.more(count)}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/**
 * The month on a phone: each day a button with its number and up to three dots for its events; the chosen day
 * (today, until another is tapped) is listed under the grid with a way into its day view. Props as MonthView's.
 */
function CompactMonth({
  weeks,
  month,
  today,
  occurrences,
  memberColors,
  timeZone,
  locale,
  hourCycle,
  labels,
  onSelect,
  onSelectDay,
  className,
}: Omit<MonthViewProps, "compact" | "fit">) {
  const [chosen, setChosen] = useState<string | null>(null);
  const days = weeks.flat();
  const selected =
    days.find((day) => day.toString() === chosen) ??
    days.find((day) => day.equals(today)) ??
    month?.toPlainDate({ day: 1 }) ??
    days[0];
  if (selected === undefined) return null;
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone });
  const longDate = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone,
  });
  const spans = occurrences.map((occurrence) => ({ occurrence, ...daysOf(occurrence, timeZone) }));
  const colorsOn = (day: Temporal.PlainDate) =>
    spans
      .filter(
        ({ startDate, endDate }) =>
          Temporal.PlainDate.compare(startDate, day) <= 0 &&
          Temporal.PlainDate.compare(day, endDate) < 0,
      )
      .slice(0, 3)
      .map(({ occurrence }) => occurrence.color);
  return (
    <div
      className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto", className)}
      data-month={month?.toString()}
    >
      <div className="grid grid-cols-7">
        {weeks[0]?.map((day) => (
          <span
            key={day.toString()}
            className="py-1 text-center text-caption font-semibold text-text-muted"
          >
            {weekday.format(toDate(day, timeZone))}
          </span>
        ))}
      </div>
      {weeks.map((row) => (
        <div key={row[0]?.toString()} className="grid grid-cols-7" data-week={row[0]?.toString()}>
          {row.map((day) => {
            const isToday = day.equals(today);
            const outside = month !== undefined && !month.equals(day.toPlainYearMonth());
            return (
              <div
                key={day.toString()}
                className="flex justify-center py-0.5"
                data-day={day.toString()}
              >
                <button
                  type="button"
                  aria-label={longDate.format(toDate(day, timeZone))}
                  aria-pressed={day.equals(selected)}
                  aria-current={isToday ? "date" : undefined}
                  className={cn(
                    "flex h-11 w-10 flex-col items-center gap-1 rounded-md pt-1 text-sm aria-pressed:bg-muted",
                    outside && "text-text-muted",
                  )}
                  onClick={() => {
                    setChosen(day.toString());
                  }}
                >
                  <span
                    className={cn(
                      "flex size-6 items-center justify-center rounded-full font-bold tabular-nums",
                      isToday && "bg-primary text-primary-foreground",
                    )}
                  >
                    {day.day}
                  </span>
                  <span aria-hidden className="flex h-1.5 gap-0.5">
                    {colorsOn(day).map((color, index) => (
                      <span
                        // The same colour can appear twice; the position keeps keys unique.
                        key={`${color}-${String(index)}`}
                        className="size-1.5 rounded-full"
                        style={{ backgroundColor: `var(--member-${color}-accent)` }}
                      />
                    ))}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      ))}
      <div className="mt-2 flex flex-col gap-1 border-t border-border pt-2">
        <AgendaDay
          day={selected}
          today={today}
          occurrences={occurrences}
          memberColors={memberColors}
          timeZone={timeZone}
          locale={locale}
          hourCycle={hourCycle}
          labels={labels}
          onSelect={onSelect}
        />
        <Button
          variant="link"
          size="sm"
          className="self-start px-0"
          onClick={() => onSelectDay?.(selected)}
        >
          {labels.openDay}
        </Button>
      </div>
    </div>
  );
}

/**
 * The days an occurrence covers in the household zone, the end exclusive: an all-day event's dates, or the dates
 * of a timed event's start and end (an end at midnight belongs to the day before).
 *
 * @param occurrence - The occurrence.
 * @param timeZone - The household zone.
 * @returns The first day and the day after the last.
 */
function daysOf(
  occurrence: Occurrence,
  timeZone: string,
): { startDate: Temporal.PlainDate; endDate: Temporal.PlainDate } {
  if (occurrence.when.allDay) {
    return { startDate: occurrence.when.startDate, endDate: occurrence.when.endDate };
  }
  const start = occurrence.when.start.toZonedDateTimeISO(timeZone);
  const end = occurrence.when.end.toZonedDateTimeISO(timeZone);
  const startDate = start.toPlainDate();
  const endsAtMidnight = end.hour === 0 && end.minute === 0 && end.second === 0;
  const lastDate = endsAtMidnight ? end.toPlainDate().subtract({ days: 1 }) : end.toPlainDate();
  const endDate = (Temporal.PlainDate.compare(lastDate, startDate) < 0 ? startDate : lastDate).add({
    days: 1,
  });
  return { startDate, endDate };
}

/**
 * The colours of an occurrence's members, in assignment order.
 *
 * @param occurrence - The occurrence.
 * @param memberColors - The members' colours.
 * @returns The colours of the members that are known.
 */
function colorsOf(
  occurrence: Occurrence,
  memberColors: ReadonlyMap<string, MemberColor>,
): MemberColor[] {
  return occurrence.memberIds.flatMap((id) => {
    const color = memberColors.get(id);
    return color === undefined ? [] : [color];
  });
}

/**
 * An occurrence's identity on the grid.
 *
 * @param occurrence - The occurrence.
 * @returns Its event and original start.
 */
function keyOf(occurrence: Occurrence): string {
  return `${occurrence.eventId}/${occurrence.originalStart}`;
}

/**
 * The lanes each week shows: as many as fit the month's box, so the month fits the screen rather than scrolling
 * (#1332). The box takes the height its page gives it, never its weeks', so the lanes never feed back into the height
 * they are counted from; without `fit` (the gallery, which gives it none) it keeps all {@link MONTH_LANES}.
 *
 * Side effect: observes the box's size while mounted and fitting.
 *
 * @param box - The month's scroll box, its first child the weekday names.
 * @param weeks - How many weeks it shows.
 * @param fit - Whether to fit the box.
 * @returns The lanes per week; {@link MONTH_LANES} until measured, without `fit`, and where `ResizeObserver` doesn't
 *   exist.
 */
function useLanes(box: RefObject<HTMLDivElement | null>, weeks: number, fit: boolean): number {
  const [lanes, setLanes] = useState(MONTH_LANES);
  useEffect(() => {
    const element = box.current;
    if (!fit || element === null || typeof ResizeObserver === "undefined") return undefined;
    const measure = () => {
      const names = element.firstElementChild;
      const header = names instanceof HTMLElement ? names.offsetHeight : 0;
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setLanes(lanesThatFit(element.clientHeight - header, weeks, rem));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [box, weeks, fit]);
  return fit ? lanes : MONTH_LANES;
}
