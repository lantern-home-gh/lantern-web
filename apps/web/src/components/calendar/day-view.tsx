// day-view.tsx: the day view (SPEC Section 8.4): one time-grid column for the day, or one per member with an
// everyone column when "split by member" is on.
"use client";

import type { Buddy, Temporal, MemberColor, Occurrence } from "@app/shared";
import { MemberAvatar } from "../member-avatar";
import { splitByMember } from "./split";
import { DayHeading, TimeGrid, type GridColumn } from "./time-grid";

/** What a split column needs to know about its member. */
export interface DayViewMember {
  readonly id: string;
  readonly name: string;
  readonly color: MemberColor;
  readonly avatarEmoji: string | null;
  /** Their photo avatar's thumbnail, if they have one (PHO-1). */
  readonly avatarUrl?: string | null;
  /** Their buddy avatar, if they chose one (THM-3). */
  readonly buddyId?: Buddy | null;
}

export interface DayViewProps {
  readonly day: Temporal.PlainDate;
  readonly today: Temporal.PlainDate;
  /** The current time, for the line across the columns when the day is today; none hides it. */
  readonly now?: Temporal.ZonedDateTime;
  readonly occurrences: readonly Occurrence[];
  /** The members to split by, in display order; none for the single column. */
  readonly splitBy?: readonly DayViewMember[];
  readonly memberColors: ReadonlyMap<string, MemberColor>;
  readonly timeZone: string;
  readonly locale: string;
  readonly hourCycle: "h12" | "h24";
  readonly startHour?: number;
  readonly endHour?: number;
  readonly labels: { readonly allDay: string; readonly everyone: string };
  readonly onSelect?: (occurrence: Occurrence) => void;
  readonly className?: string;
}

/** The day grid. */
export function DayView({
  day,
  today,
  occurrences,
  splitBy,
  locale,
  timeZone,
  labels,
  ...grid
}: DayViewProps) {
  const columns: GridColumn[] =
    splitBy === undefined
      ? [
          {
            key: day.toString(),
            day,
            header: (
              <DayHeading
                day={day}
                today={today}
                locale={locale}
                timeZone={timeZone}
                weekday="long"
              />
            ),
            occurrences,
          },
        ]
      : splitByMember(
          occurrences,
          splitBy.map((member) => member.id),
        ).map((column) => {
          const member = splitBy.find((candidate) => candidate.id === column.memberId);
          return {
            key: column.memberId ?? "everyone",
            day,
            memberId: column.memberId,
            header:
              member === undefined ? (
                <span className="flex h-10 items-center text-body font-semibold">
                  {labels.everyone}
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  <MemberAvatar
                    name={member.name}
                    color={member.color}
                    emoji={member.avatarEmoji}
                    buddy={member.buddyId ?? null}
                    photoUrl={member.avatarUrl}
                    size="sm"
                    decorative
                  />
                  <span className="truncate text-body font-semibold">{member.name}</span>
                </span>
              ),
            occurrences: column.occurrences,
          };
        });
  return (
    <TimeGrid
      {...grid}
      locale={locale}
      timeZone={timeZone}
      labels={{ allDay: labels.allDay }}
      columns={columns}
    />
  );
}
