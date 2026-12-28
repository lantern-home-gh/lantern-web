// time-grid.tsx: the time grid behind the week and day views (SPEC Section 8.4).

// Columns under their headers, an all-day strip whose events span consecutive day columns, and a grid with hour labels,
// a current-time line on today's columns, and event blocks laid out side by side where they overlap. A column is a day
// (the week view), or a day seen through one member (the day view split by member). On a larger screen the grid shows
// only the hours it needs and fits them to its height without scrolling (#1528); on a phone it scrolls through the whole
// day. Shared by the app and the display.
"use client";

import { Temporal, type MemberColor, type Occurrence } from "@app/shared";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/utils";
import { isPendingOccurrence } from "@/lib/offline-writes-events";
import { useMediaQuery } from "@/lib/use-media-query";
import { EventBlock } from "./event-block";
import { hourLabels } from "./hour-labels";
import { eventHeight, gridHours, layoutColumns, type GridHours, type LayoutItem } from "./layout";

/** One column of the grid. */
export interface GridColumn {
  readonly key: string;
  /** The day the column shows; the all-day strip spans consecutive days. */
  readonly day: Temporal.PlainDate;
  readonly header: ReactNode;
  /** The occurrences the column shows; those outside its day are clipped away. */
  readonly occurrences: readonly Occurrence[];
  /** The member the column belongs to in a split day view, `null` for the everyone column, absent otherwise. */
  readonly memberId?: string | null;
}

export interface TimeGridProps {
  readonly columns: readonly GridColumn[];
  /** The current time, for the line across today's columns; none hides it (the gallery). */
  readonly now?: Temporal.ZonedDateTime;
  /** Each member's colour, for the dots on events with several members. */
  readonly memberColors: ReadonlyMap<string, MemberColor>;
  readonly timeZone: string;
  readonly locale: string;
  readonly hourCycle: "h12" | "h24";
  /** The household's first hour: where a phone's grid opens, and the latest a larger screen's starts. */
  readonly startHour?: number;
  /** The household's end hour: a phone's last without scrolling, and the earliest a larger screen's ends. */
  readonly endHour?: number;
  readonly labels: { readonly allDay: string };
  readonly onSelect?: (occurrence: Occurrence) => void;
  readonly className?: string;
}

/**
 * A column header for a day: the weekday over the date number, today's on the accent circle.
 *
 * @param props - The day and how to show it.
 * @param props.day - The day.
 * @param props.today - Today, for the accent circle and `aria-current`.
 * @param props.locale - The household locale.
 * @param props.timeZone - The household zone.
 * @param props.weekday - Abbreviated (the week and schedule) or spelt out (the day view).
 */
export function DayHeading({
  day,
  today,
  locale,
  timeZone,
  weekday = "short",
}: {
  readonly day: Temporal.PlainDate;
  readonly today: Temporal.PlainDate;
  readonly locale: string;
  readonly timeZone: string;
  readonly weekday?: "short" | "long";
}) {
  const isToday = day.equals(today);
  return (
    <>
      <span className="text-caption font-semibold tracking-wide text-text-muted uppercase">
        {new Intl.DateTimeFormat(locale, { weekday, timeZone }).format(toDate(day, timeZone))}
      </span>
      <span
        className={cn(
          "mt-0.5 flex size-8 items-center justify-center rounded-pill text-body font-bold tabular-nums",
          isToday && "bg-primary text-primary-foreground",
        )}
        aria-current={isToday ? "date" : undefined}
      >
        {day.day}
      </span>
    </>
  );
}

/**
 * The fewest pixels per hour on a phone's grid: 56 keeps a 30-minute event at a 28 px block, enough for one line of
 * text. Where the household's hours fit in more, they stretch to fill it.
 */
const HOUR_HEIGHT = 56;

/**
 * The fewest on a larger screen, where the grid shows only the hours it needs (`gridHours`: the household's, widened
 * for events and the current time) and fits them to its height rather than scroll (#1332, #1528). Only a range too long
 * for this scrolls, within itself.
 */
const FIT_HOUR_HEIGHT = 28;

/** Room above the first hour's line for its label, which is centred on the line and would otherwise be cut off. */
const LABEL_ROOM = 8;

/** A larger screen: a tablet or a desktop, as the sidebar's own breakpoint draws the line. */
const WIDE = "(min-width: 48rem)";
const MINUTES_PER_DAY = 24 * 60;

/** A timed occurrence's part that falls on one day. */
interface Segment {
  readonly occurrence: Occurrence;
  readonly key: string;
  /** Minutes from the day's midnight; the end is exclusive and at most the day's length. */
  readonly start: number;
  readonly end: number;
}

/** The grid. */
export function TimeGrid({
  columns,
  now,
  memberColors,
  timeZone,
  locale,
  hourCycle,
  startHour = 7,
  endHour = 21,
  labels,
  onSelect,
  className,
}: TimeGridProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const wide = useMediaQuery(WIDE);
  const segments = columns.map((column) => segmentsOf(column.occurrences, column.day, timeZone));
  const nowMinutes =
    now !== undefined && columns.some((column) => now.toPlainDate().equals(column.day))
      ? minutesOf(now)
      : null;
  // A larger screen shows only the hours it needs, so the calendar fits the screen (#1528); a phone keeps the whole day
  // and scrolls through it at the hours' usual size.
  const range: GridHours = wide
    ? gridHours(startHour, endHour, segments.flat(), nowMinutes)
    : { first: 0, last: 24 };
  const fitHours = wide ? range.last - range.first : Math.max(endHour - startHour, 1);
  const hourHeight = useHourHeight(viewportRef, fitHours, wide ? FIT_HOUR_HEIGHT : HOUR_HEIGHT);
  const first = columns[0]?.day;
  // NOTE: the day as text, since the screen makes new `PlainDate`s on every render (each minute, each refetch, each
  // selection), and the grid scrolled back to the start hour each time it depended on the object itself.
  const firstDay = first?.toString();
  useEffect(() => {
    // Open on the household's day, not on midnight: on a phone the earlier hours are a scroll away, and on a larger
    // screen only a range too long to fit scrolls at all. Again on another day, and when the hours stretch or the range
    // moves, since the same hour is then elsewhere.
    scrollerRef.current?.scrollTo({ top: Math.max(0, startHour - range.first) * hourHeight });
  }, [startHour, firstDay, hourHeight, range.first]);

  const hourNames = hourLabels(locale, hourCycle);
  const time = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: hourCycle === "h12" ? "h12" : "h23",
    timeZone,
  });
  if (first === undefined) return null;
  const template = {
    gridTemplateColumns: `3rem repeat(${String(columns.length)}, minmax(0, 1fr))`,
  };

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
      <div className="grid border-b border-border" style={template}>
        <div />
        {columns.map((column) => (
          <div key={column.key} className="flex flex-col items-center py-2 text-center">
            {column.header}
          </div>
        ))}
      </div>
      <AllDayStrip
        columns={columns}
        memberColors={memberColors}
        label={labels.allDay}
        onSelect={onSelect}
      />
      {/* The viewport takes the height left under the headers, or the hours it fits at the fewest pixels where the
          page around it sets no height (the gallery). Its scroller is absolute, so the hours inside never feed back
          into the height they are sized from. */}
      <div
        ref={viewportRef}
        className="relative min-h-0"
        style={{ flex: `1 1 ${String(fitHours * HOUR_HEIGHT + LABEL_ROOM + 1)}px` }}
      >
        <div ref={scrollerRef} className="absolute inset-0 overflow-y-auto" data-testid="time-grid">
          {/* Clipped, so a short event's block reaching past the last hour (it's never under 24 px) can't make a grid
              that fits scroll after all. */}
          <div
            className="relative grid overflow-hidden"
            style={{
              ...template,
              height: `${String((range.last - range.first) * hourHeight + LABEL_ROOM)}px`,
              paddingTop: `${String(LABEL_ROOM)}px`,
            }}
          >
            <div className="relative">
              {hoursOf(range).map((hour) => (
                <span
                  key={hour}
                  className="absolute right-2 -translate-y-1/2 text-caption text-text-muted tabular-nums"
                  style={{ top: `${String((hour - range.first) * hourHeight)}px` }}
                >
                  {hourNames[hour]}
                </span>
              ))}
            </div>
            {columns.map((column, index) => (
              <DayColumn
                key={column.key}
                column={column}
                segments={segments[index] ?? []}
                memberColors={memberColors}
                hourHeight={hourHeight}
                range={range}
                nowMinutes={now?.toPlainDate().equals(column.day) ? minutesOf(now) : null}
                format={time}
                onSelect={onSelect}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Pixels per hour for a grid viewport: the hours to fit fill its height, at no fewer than `least` each.
 *
 * Side effect: observes the viewport's size while mounted.
 *
 * @param viewport - The element whose height the hours fill.
 * @param hours - How many hours should fit: the range a larger screen shows, or a phone's household hours.
 * @param least - The fewest pixels per hour: `FIT_HOUR_HEIGHT` on a larger screen, `HOUR_HEIGHT` on a phone.
 * @returns Pixels per hour; `HOUR_HEIGHT` until measured, and where `ResizeObserver` doesn't exist.
 */
function useHourHeight(
  viewport: RefObject<HTMLDivElement | null>,
  hours: number,
  least: number,
): number {
  const [height, setHeight] = useState(HOUR_HEIGHT);
  useEffect(() => {
    const element = viewport.current;
    if (element === null || typeof ResizeObserver === "undefined") return undefined;
    // Whole pixels, with the first label's room and the 1 px of the last hour's line left out, so the grid fits.
    const measure = () => {
      setHeight(Math.max(least, Math.floor((element.clientHeight - LABEL_ROOM - 1) / hours)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [viewport, hours, least]);
  return height;
}

/**
 * The hours of a range, in order.
 *
 * @param range - The grid's hours.
 * @returns Each hour from `first` up to, not including, `last`.
 */
function hoursOf(range: GridHours): number[] {
  return Array.from({ length: range.last - range.first }, (_, index) => range.first + index);
}

/**
 * The strip of all-day and multi-day events under the headers; present even when empty so the grid doesn't jump. An
 * event spans a run of consecutive day columns that all show it, so it is one bar across the week and one cell per
 * member in a split day. It keeps its rows' height, scrolling past about five, and the grid below takes the rest.
 */
function AllDayStrip({
  columns,
  memberColors,
  label,
  onSelect,
}: {
  readonly columns: readonly GridColumn[];
  readonly memberColors: ReadonlyMap<string, MemberColor>;
  readonly label: string;
  readonly onSelect?: (occurrence: Occurrence) => void;
}) {
  const items = allDayRuns(columns);
  return (
    <div
      // NOTE: `shrink-0`: as a flex item with its own minimum height, it shrank under the grid's large flex basis and its
      // third row spilled over the hours (#800).
      className="grid max-h-40 min-h-8 shrink-0 gap-y-1 overflow-y-auto border-b border-border py-1"
      style={{ gridTemplateColumns: `3rem repeat(${String(columns.length)}, minmax(0, 1fr))` }}
      aria-label={label}
      role="list"
    >
      <span className="text-caption text-text-muted self-center pr-2 text-right">
        {items.length > 0 ? label : ""}
      </span>
      {items.map(({ occurrence, from, to }) => (
        <div
          key={`${String(from)}/${keyOf(occurrence)}`}
          role="listitem"
          className="px-0.5"
          style={{ gridColumn: `${String(from + 2)} / ${String(to + 2)}` }}
        >
          <EventBlock
            compact
            title={occurrence.title}
            pending={isPendingOccurrence(occurrence)}
            color={occurrence.color}
            memberColors={colorsOf(occurrence, memberColors)}
            onClick={() => onSelect?.(occurrence)}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * The all-day items as runs over the columns: an item starts at the first column showing it and extends over the
 * following columns while each is the next day and shows it too. Columns are 0-based; `to` is exclusive.
 *
 * @param columns - The grid's columns.
 * @returns The runs, in column order.
 */
function allDayRuns(
  columns: readonly GridColumn[],
): { occurrence: Occurrence; from: number; to: number }[] {
  const runs: { occurrence: Occurrence; from: number; to: number }[] = [];
  const continued = new Set<string>();
  columns.forEach((column, index) => {
    for (const occurrence of column.occurrences) {
      if (!occurrence.when.allDay || !coversDay(occurrence, column.day)) continue;
      const key = keyOf(occurrence);
      if (continued.has(`${String(index)}/${key}`)) continue;
      let to = index + 1;
      for (;;) {
        const next = columns[to];
        if (!next?.day.equals(column.day.add({ days: to - index }))) break;
        if (
          !next.occurrences.some((other) => keyOf(other) === key) ||
          !coversDay(occurrence, next.day)
        ) {
          break;
        }
        continued.add(`${String(to)}/${key}`);
        to += 1;
      }
      runs.push({ occurrence, from: index, to });
    }
  });
  return runs;
}

/**
 * Whether an all-day occurrence covers a day (the end date is exclusive).
 *
 * @param occurrence - An all-day occurrence.
 * @param day - The day.
 * @returns Whether it does.
 */
function coversDay(occurrence: Occurrence, day: Temporal.PlainDate): boolean {
  if (!occurrence.when.allDay) return false;
  const { startDate, endDate } = occurrence.when;
  return (
    Temporal.PlainDate.compare(startDate, day) <= 0 && Temporal.PlainDate.compare(day, endDate) < 0
  );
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

/** One column of the time grid, with the current-time line when its day is today. */
function DayColumn({
  column,
  segments,
  memberColors,
  hourHeight,
  range,
  nowMinutes,
  format,
  onSelect,
}: {
  readonly column: GridColumn;
  readonly segments: readonly Segment[];
  readonly memberColors: ReadonlyMap<string, MemberColor>;
  /** Pixels per hour, from the grid. */
  readonly hourHeight: number;
  /** The hours the grid shows; times are placed from the start of its first. */
  readonly range: GridHours;
  readonly nowMinutes: number | null;
  readonly format: Intl.DateTimeFormat;
  readonly onSelect?: (occurrence: Occurrence) => void;
}) {
  const items: LayoutItem[] = segments.map((segment) => ({
    id: segment.key,
    start: segment.start,
    // A block is at least half an hour tall so its text fits, and the layout sees the same footprint.
    end: Math.max(segment.end, segment.start + 30),
  }));
  const placements = layoutColumns(items);
  // Pixels from the grid's top for a time of day, in minutes from midnight.
  const topOf = (minutes: number) => (minutes / 60 - range.first) * hourHeight;
  const nowShown =
    nowMinutes !== null && nowMinutes >= range.first * 60 && nowMinutes < range.last * 60;
  return (
    <div
      className="relative border-l border-border"
      data-day={column.day.toString()}
      data-member={column.memberId === undefined ? undefined : (column.memberId ?? "everyone")}
    >
      {hoursOf(range).map((hour) => (
        <div
          key={hour}
          className="absolute inset-x-0 border-t border-border/60"
          style={{ top: `${String(topOf(hour * 60))}px` }}
          aria-hidden
        />
      ))}
      {segments.map((segment) => {
        const placement = placements.get(segment.key) ?? { column: 0, columns: 1 };
        const minutes = segment.end - segment.start;
        const width = 100 / placement.columns;
        const { when } = segment.occurrence;
        return (
          <div
            key={segment.key}
            className="absolute px-0.5"
            style={{
              top: `${String(topOf(segment.start))}px`,
              height: `${String(eventHeight(minutes, hourHeight))}px`,
              left: `${String(placement.column * width)}%`,
              width: `${String(width)}%`,
            }}
          >
            <EventBlock
              className="h-full"
              compact={minutes < 45}
              title={segment.occurrence.title}
              pending={isPendingOccurrence(segment.occurrence)}
              time={when.allDay ? undefined : format.format(toJsDate(when.start))}
              color={segment.occurrence.color}
              memberColors={colorsOf(segment.occurrence, memberColors)}
              onClick={() => onSelect?.(segment.occurrence)}
            />
          </div>
        );
      })}
      {nowShown && (
        // The canvas's current time: a red line with a dot where it starts, in the --now token (not shadcn's accent,
        // which is its hover tint and vanished on the page).
        <div
          className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-now"
          style={{ top: `${String(topOf(nowMinutes))}px` }}
          data-testid="current-time"
          aria-hidden
        >
          <span className="absolute -top-px left-0 size-2 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-now" />
        </div>
      )}
    </div>
  );
}

/**
 * The parts of the timed occurrences that fall on a day, in the household zone, so an event that crosses
 * midnight shows on both days.
 *
 * @param occurrences - Timed occurrences.
 * @param day - The day.
 * @param timeZone - The household zone.
 * @returns The segments, clipped to the day.
 */
function segmentsOf(
  occurrences: readonly Occurrence[],
  day: Temporal.PlainDate,
  timeZone: string,
): Segment[] {
  const dayStart = day.toZonedDateTime(timeZone);
  const dayEnd = day.add({ days: 1 }).toZonedDateTime(timeZone);
  const segments: Segment[] = [];
  for (const occurrence of occurrences) {
    if (occurrence.when.allDay) continue;
    const start = occurrence.when.start.toZonedDateTimeISO(timeZone);
    const end = occurrence.when.end.toZonedDateTimeISO(timeZone);
    if (Temporal.ZonedDateTime.compare(start, dayEnd) >= 0) continue;
    if (Temporal.ZonedDateTime.compare(end, dayStart) <= 0) continue;
    const from = Temporal.ZonedDateTime.compare(start, dayStart) < 0 ? 0 : minutesOf(start);
    const to = Temporal.ZonedDateTime.compare(end, dayEnd) >= 0 ? MINUTES_PER_DAY : minutesOf(end);
    segments.push({ occurrence, key: keyOf(occurrence), start: from, end: to });
  }
  return segments;
}

/**
 * Minutes since the day's midnight, by the wall clock (so a DST day still places 09:00 at the 09:00 line).
 *
 * @param zoned - A time in the household zone.
 * @returns Minutes.
 */
function minutesOf(zoned: Temporal.ZonedDateTime): number {
  return zoned.hour * 60 + zoned.minute;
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
 * A `Date` for `Intl` from a day (and hour) in a zone. `Intl` formats only `Date`s, so this is the one place the
 * grid makes one; it does no arithmetic with it.
 *
 * @param day - The day.
 * @param timeZone - The zone.
 * @param hour - The hour, default midnight.
 * @returns The instant as a `Date`.
 */
export function toDate(day: Temporal.PlainDate, timeZone: string, hour = 0): Date {
  return toJsDate(day.toZonedDateTime({ timeZone, plainTime: { hour } }).toInstant());
}

/**
 * A `Date` for `Intl` from an instant.
 *
 * @param instant - The instant.
 * @returns The `Date`.
 */
export function toJsDate(instant: Temporal.Instant): Date {
  // eslint-disable-next-line no-restricted-syntax -- Intl.DateTimeFormat formats Dates; no arithmetic happens here.
  return new Date(instant.epochMilliseconds);
}
