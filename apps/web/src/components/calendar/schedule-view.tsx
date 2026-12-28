// schedule-view.tsx: the schedule view (SPEC Section 8.4): consecutive day columns of event cards stacked in time
// order, with no time grid; on a phone, the same days as one agenda list.

// The most glanceable view, and the default on phones and 10-inch displays.
"use client";

import { Temporal, type MemberColor, type Occurrence } from "@app/shared";
import { cn } from "@/lib/utils";
import { isPendingOccurrence } from "@/lib/offline-writes-events";
import { AgendaDay, onDay } from "./agenda";
import { EventBlock } from "./event-block";
import { scheduleTimeFormatter } from "./schedule-time";
import { DayHeading } from "./time-grid";

export interface ScheduleViewProps {
  /** The days, first to last. */
  readonly days: readonly Temporal.PlainDate[];
  readonly today: Temporal.PlainDate;
  readonly occurrences: readonly Occurrence[];
  /** Each member's colour, for the dots on events with several members. */
  readonly memberColors: ReadonlyMap<string, MemberColor>;
  readonly timeZone: string;
  readonly locale: string;
  readonly hourCycle: "h12" | "h24";
  readonly labels: { readonly allDay: string; readonly empty: string };
  readonly onSelect?: (occurrence: Occurrence) => void;
  /** `columns` side by side (the display, wider screens), or `agenda`: one list, a day under the next (phones). */
  readonly layout?: "columns" | "agenda";
  readonly className?: string;
}

/** The schedule: day columns, or the agenda list. */
export function ScheduleView({
  days,
  today,
  occurrences,
  memberColors,
  timeZone,
  locale,
  hourCycle,
  labels,
  onSelect,
  layout = "columns",
  className,
}: ScheduleViewProps) {
  if (layout === "agenda") {
    return (
      <div className={cn("flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto", className)}>
        {days.map((day) => (
          <AgendaDay
            key={day.toString()}
            day={day}
            today={today}
            occurrences={occurrences}
            memberColors={memberColors}
            timeZone={timeZone}
            locale={locale}
            hourCycle={hourCycle}
            labels={labels}
            onSelect={onSelect}
          />
        ))}
      </div>
    );
  }
  const timeText = scheduleTimeFormatter(locale, timeZone, hourCycle);
  return (
    <div
      className={cn("grid min-h-0 flex-1", className)}
      style={{ gridTemplateColumns: `repeat(${String(days.length)}, minmax(0, 1fr))` }}
    >
      {days.map((day) => {
        const items = onDay(occurrences, day, timeZone);
        return (
          <div
            key={day.toString()}
            className="flex min-h-0 flex-col border-l border-border first:border-l-0"
            data-day={day.toString()}
          >
            <div className="flex flex-col items-center border-b border-border py-2 text-center">
              <DayHeading day={day} today={today} locale={locale} timeZone={timeZone} />
            </div>
            {items.length === 0 ? (
              <p className="px-2 py-3 text-center text-caption text-text-muted">{labels.empty}</p>
            ) : (
              <ul className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-1 py-2">
                {items.map((occurrence) => (
                  <li key={`${occurrence.eventId}/${occurrence.originalStart}`}>
                    <EventBlock
                      title={occurrence.title}
                      pending={isPendingOccurrence(occurrence)}
                      time={
                        occurrence.when.allDay
                          ? labels.allDay
                          : timeText(occurrence.when.start, occurrence.when.end)
                      }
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
      })}
    </div>
  );
}
