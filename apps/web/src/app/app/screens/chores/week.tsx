// week.tsx: the Chores screen's week (#1283): each member's chores on the seven days of the household's week, today's
// checked off as on the day view and the other days read only, then anyone's in a row of their own.
"use client";

import type { MemberRole, Temporal } from "@app/shared";
import { UsersIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ChoreCard } from "@/components/chores/chore-card";
import { ANYONE_TAB, ColumnTabs } from "@/components/chores/column-tabs";
import { Bone, LoadingRows } from "@/components/loading-skeletons";
import { MemberAvatar } from "@/components/member-avatar";
import { useChoreChecks } from "@/lib/chore-checks";
import type { Surface } from "@/lib/navigation";
import { useChoreDaysView, type ChoreOccurrenceShown } from "@/lib/offline-chores";
import { useMembers } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { shownColumn } from "./column-tab";
import { weekRows, type WeekRow } from "./week-view";

export interface ChoresWeekProps {
  readonly surface: Surface;
  readonly role?: MemberRole | null;
  readonly selfId?: string | null;
  /** The week's seven days, first to last. */
  readonly days: readonly Temporal.PlainDate[];
  /** The household's today, whose chores alone are checked off here. */
  readonly today: Temporal.PlainDate;
  /** The household's zone, for the days' names. */
  readonly timeZone: string;
  /** Whether a member's row shows: a display's members and the header's chips. */
  readonly shown: (memberId: string) => boolean;
  /** On a phone in the app, one row at a time under a tab each, as the day view's columns (#1663). */
  readonly phone: boolean;
  /** The address's `?member=`, the tab a phone shows. */
  readonly chosen: string | null;
  /** Called with the tab a phone chooses. */
  readonly onChoose: (key: string) => void;
  /** Called with a chore's id when its title is pressed, to open it in the editor; none leaves titles as text. */
  readonly onOpen?: (choreId: string) => void;
}

/**
 * The week, a section per row: the member's avatar and name over their seven days, each day a cell with its chores
 * as compact cards. The cells sit in a grid that fits as many across as there's room for, so a wide screen shows the
 * week in a line, and a portrait display or a phone wraps it, each cell naming its day. Today's cell is marked and its
 * chores are checked off by the day view's rules (`useChoreChecks`); the other days show what was done or is due, their
 * checks disabled, as the day view's are on a day after today. A day still loading pulses; one that can't load offline
 * says so.
 *
 * @param props - The week and how to show it.
 * @param props.surface - The app or a display.
 * @param props.role - The signed-in member's role, for who may check what.
 * @param props.selfId - The signed-in member, whose own tab a phone starts on.
 * @param props.days - The week's seven days, first to last.
 * @param props.today - The household's today, whose chores alone are checked off here.
 * @param props.timeZone - The household's zone, for the days' names.
 * @param props.shown - Whether a member's row shows.
 * @param props.phone - One row at a time under a tab each.
 * @param props.chosen - The address's `?member=`.
 * @param props.onChoose - Called with the tab a phone chooses.
 * @param props.onOpen - Called with a chore's id when its title is pressed.
 * @returns The week, or its skeleton while no day has loaded.
 */
export function ChoresWeek({
  surface,
  role,
  selfId,
  days,
  today,
  timeZone,
  shown,
  phone,
  chosen,
  onChoose,
  onOpen,
}: ChoresWeekProps) {
  const t = useTranslations("app.chores");
  const locale = useLocale();
  const members = useMembers();
  const reads = useChoreDaysView(days);
  const rows = weekRows(
    reads.map((read) => read.data),
    shown,
  );
  const checks = useChoreChecks({
    surface,
    role,
    selfId,
    day: today,
    today,
    whoIds: rows.flatMap((row) => (row.memberId === null ? [] : [row.memberId])),
  });
  const dayName = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    timeZone,
  });
  const memberOf = (id: string) => members.data?.find((member) => member.id === id);
  const RowTitle = surface === "app" ? "h2" : "h3";

  if (reads.every((read) => read.data === undefined)) {
    return reads.some((read) => read.unavailableOffline) ? (
      <p role="status" className="text-body text-text-muted">
        {t("offlineDay")}
      </p>
    ) : reads.some((read) => read.isPending) ? (
      <LoadingRows label={t("loading")} circle />
    ) : (
      <p role="status" className="text-body text-text-muted">
        {t("unavailable")}
      </p>
    );
  }

  // A chore's card: today's checked off as on the day view, another day's showing its state with its check disabled.
  const card = (occurrence: ChoreOccurrenceShown, columnId: string | null, isToday: boolean) => {
    const props = checks.cardProps(occurrence, columnId);
    return (
      <ChoreCard
        compact
        {...props}
        {...(isToday ? {} : { disabled: true, onToggle: undefined, onHold: undefined })}
        onOpen={
          onOpen === undefined
            ? undefined
            : () => {
                onOpen(occurrence.choreId);
              }
        }
        openLabel={t("open", { title: occurrence.title })}
      />
    );
  };

  const cell = (row: WeekRow<ChoreOccurrenceShown>, index: number) => {
    const day = days[index];
    if (day === undefined) return null;
    const isToday = day.equals(today);
    const occurrences = row.days[index];
    const read = reads[index];
    const name = dayName.format(day.toZonedDateTime(timeZone).epochMilliseconds);
    return (
      <li
        key={day.toString()}
        aria-current={isToday ? "date" : undefined}
        className={cn(
          "flex min-w-0 flex-col gap-1 rounded-card border p-2",
          isToday ? "border-primary bg-surface" : "border-border bg-surface",
        )}
      >
        <p className={cn("px-1 text-caption text-text-muted", isToday && "font-bold text-text")}>
          {isToday ? t("week.today", { day: name }) : name}
        </p>
        {occurrences === undefined ? (
          read?.unavailableOffline === true ? (
            <p className="px-1 text-caption text-text-muted">{t("week.offline")}</p>
          ) : (
            <Bone className="h-11 w-full" />
          )
        ) : occurrences.length === 0 ? (
          <p className="px-1 text-caption text-text-muted">{t("week.nothing")}</p>
        ) : (
          <ul className="flex flex-col">
            {occurrences.map((occurrence) => (
              <li key={`${occurrence.choreId}/${occurrence.key}`}>
                {card(occurrence, row.memberId, isToday)}
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  const section = (row: WeekRow<ChoreOccurrenceShown>, heading: boolean) => {
    const member = row.memberId === null ? undefined : memberOf(row.memberId);
    const name = row.memberId === null ? t("anyone") : (member?.name ?? "");
    // Anyone's has an icon in the avatar's place, as on Home's chores card (#715).
    const avatar: ReactNode =
      member === undefined ? (
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center text-text-muted"
        >
          <UsersIcon className="size-5" />
        </span>
      ) : (
        <MemberAvatar
          name={member.name}
          color={member.color}
          emoji={member.avatarEmoji}
          buddy={member.buddyId ?? null}
          photoUrl={member.avatarUrl}
          decorative
        />
      );
    return (
      <section key={row.memberId ?? ANYONE_TAB} aria-label={name} className="flex flex-col gap-2">
        {/* A phone's tab already names the row, so its heading would only repeat it. */}
        {heading && (
          <RowTitle className="flex items-center gap-3 text-body font-bold">
            {avatar}
            {name}
          </RowTitle>
        )}
        <ol className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2">
          {days.map((_, index) => cell(row, index))}
        </ol>
      </section>
    );
  };

  const tabMembers = rows.flatMap((row) => {
    const member = row.memberId === null ? undefined : memberOf(row.memberId);
    return member === undefined ? [] : [member];
  });
  const anyoneRow = rows.some((row) => row.memberId === null);
  const keys = [...tabMembers.map((member) => member.id), ...(anyoneRow ? [ANYONE_TAB] : [])];
  const tab = shownColumn(chosen, selfId, keys);
  const tabRow = rows.find((row) => (row.memberId ?? ANYONE_TAB) === tab);

  return (
    <>
      {phone ? (
        tab !== undefined &&
        tabRow !== undefined && (
          <ColumnTabs
            label={t("whose")}
            members={tabMembers}
            anyoneLabel={anyoneRow ? t("anyone") : undefined}
            value={tab}
            onValueChange={onChoose}
          >
            {section(tabRow, false)}
          </ColumnTabs>
        )
      ) : rows.length === 0 ? (
        <p className="text-body text-text-muted">{t("week.empty")}</p>
      ) : (
        // The rows scroll within the screen, as the day view's columns do, so the region takes the focus for keyboard
        // scrolling.
        <div
          role="region"
          aria-label={t("week.label")}
          tabIndex={0}
          className="flex min-h-0 flex-1 flex-col gap-6 overflow-auto rounded-xl pb-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {rows.map((row) => section(row, true))}
        </div>
      )}
      {checks.whoDialog}
    </>
  );
}
