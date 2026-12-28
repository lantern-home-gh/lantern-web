// agenda.tsx: one day as a list (SPEC Section 8.11): a heading, then each event as a row with its times on the left and
// its block on the right, all-day events first.

// The phone's schedule is a run of these days, and the phone's month view shows the chosen day's.
"use client";

import { Temporal, type MemberColor, type Occurrence } from "@app/shared";
import { cn } from "@/lib/utils";
import { isPendingOccurrence } from "@/lib/offline-writes-events";
import { EventBlock } from "./event-block";
import { toDate, toJsDate } from "./time-grid";

export interface AgendaDayProps {
  readonly day: Temporal.PlainDate;
  readonly today: Temporal.PlainDate;
  /** The range's occurrences; the day's are picked out here. */
  readonly occurrences: readonly Occurrence[];
  /** Each member's colour, for the dots on events with several members. */
  readonly memberColors: ReadonlyMap<string, MemberColor>;
  readonly timeZone: string;
  readonly locale: string;
  readonly hourCycle: "h12" | "h24";
  readonly labels: { readonly allDay: string; readonly empty: string };
  readonly onSelect?: (occurrence: Occurrence) => void;
  /** Whether to show the day's heading; Home's agenda card shows today under its own title. */
  readonly heading?: boolean;
  readonly className?: string;
}

/**
 * One day of the agenda, its date in `data-day`. The heading says "Today" or "Tomorrow" where that applies, in the
 * locale's words, and sticks to the top of the scrolling list while its events pass under it.
 */
export function AgendaDay({
  day,
  today,
  occurrences,
  memberColors,
  timeZone,
  locale,
  hourCycle,
  labels,
  onSelect,
  heading = true,
  className,
}: AgendaDayProps) {
  const time = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: hourCycle === "h12" ? "h12" : "h23",
    timeZone,
  });
  const date = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone,
  }).format(toDate(day, timeZone));
  const offset = today.until(day, { largestUnit: "days" }).days;
  const relative =
    offset === 0 || offset === 1
      ? new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(offset, "day")
      : null;
  const items = onDay(occurrences, day, timeZone);
  return (
    <div className={cn("flex flex-col gap-1.5", className)} data-day={day.toString()}>
      {heading && (
        <h2
          className="sticky top-0 z-10 bg-background py-1 text-sm font-extrabold"
          aria-current={offset === 0 ? "date" : undefined}
        >
          {relative === null ? (
            date
          ) : (
            <>
              {relative.charAt(0).toLocaleUpperCase(locale) + relative.slice(1)}{" "}
              <span className="font-medium text-text-muted">{date}</span>
            </>
          )}
        </h2>
      )}
      {items.length === 0 ? (
        <p className="py-1 pl-18 text-caption text-text-muted">{labels.empty}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {items.map((occurrence) => (
            // Rows align to the top, so a card keeps its own height beside a two-line time.
            <li
              key={`${occurrence.eventId}/${occurrence.originalStart}`}
              className="flex items-start gap-2"
            >
              {/* Wide enough for "10:00 AM" on one line in 12-hour time. */}
              <span
                className="flex w-16 shrink-0 flex-col items-end pt-1 text-caption whitespace-nowrap tabular-nums"
                data-slot="agenda-time"
              >
                {occurrence.when.allDay ? (
                  <span className="text-text-muted">{labels.allDay}</span>
                ) : (
                  <>
                    <span className="font-bold">
                      {time.format(toJsDate(occurrence.when.start))}
                    </span>
                    <span className="text-text-muted">
                      {time.format(toJsDate(occurrence.when.end))}
                    </span>
                  </>
                )}
              </span>
              <EventBlock
                className="min-w-0 flex-1 py-2"
                title={occurrence.title}
                pending={isPendingOccurrence(occurrence)}
                color={occurrence.color}
                memberColors={occurrence.memberIds.flatMap((id) => {
                  const color = memberColors.get(id);
                  return color === undefined ? [] : [color];
                })}
                onClick={() => onSelect?.(occurrence)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Whether an occurrence is over: a timed one that has ended. An all-day one lasts its days.
 *
 * @param occurrence - The occurrence.
 * @param now - Now.
 * @returns True once a timed occurrence has ended.
 */
export function isOver(occurrence: Occurrence, now: Temporal.Instant): boolean {
  return !occurrence.when.allDay && Temporal.Instant.compare(occurrence.when.end, now) <= 0;
}

/**
 * The occurrences on a day, all-day ones first and then timed ones by start, in the household zone. A multi-day
 * event is on each of its days.
 *
 * @param occurrences - The range's occurrences.
 * @param day - The day.
 * @param timeZone - The household zone.
 * @returns The day's occurrences, in order.
 */
export function onDay(
  occurrences: readonly Occurrence[],
  day: Temporal.PlainDate,
  timeZone: string,
): Occurrence[] {
  const dayStart = day.toZonedDateTime(timeZone).toInstant();
  const dayEnd = day.add({ days: 1 }).toZonedDateTime(timeZone).toInstant();
  const allDay = occurrences.filter(
    (occurrence) =>
      occurrence.when.allDay &&
      Temporal.PlainDate.compare(occurrence.when.startDate, day) <= 0 &&
      Temporal.PlainDate.compare(day, occurrence.when.endDate) < 0,
  );
  const timed = occurrences
    .filter(
      (occurrence) =>
        !occurrence.when.allDay &&
        Temporal.Instant.compare(occurrence.when.start, dayEnd) < 0 &&
        Temporal.Instant.compare(occurrence.when.end, dayStart) > 0,
    )
    .sort((a, b) =>
      a.when.allDay || b.when.allDay ? 0 : Temporal.Instant.compare(a.when.start, b.when.start),
    );
  return [...allDay, ...timed];
}
