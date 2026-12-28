// history.tsx: the adults' History page (the canvas's History board): a week of each member's chores, done against
// due with the rate, anyone's they did, the stars earned, a bar for each day, and what they missed.
"use client";

import type { ChoreHistory, Member } from "@app/shared";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { LoadingPanels } from "@/components/loading-skeletons";
import { IconButton } from "@/components/icon-button";
import { MemberAvatar } from "@/components/member-avatar";
import { Button } from "@/components/ui/button";
import { goBack } from "@/lib/back-navigation";
import { screenPath } from "@/lib/navigation";
import { useChoreHistory, useHousehold, useMembers, usePointsOn } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { useDocumentTitle } from "@/lib/document-title";
import { dueWords, pagedWeek, weekRange } from "./week-pages";

/** The tallest a day's bar grows, in pixels, for the busiest day of a member's week. */
const BAR_HEIGHT = 64;

/**
 * One member's week: their header in their colours with the rate, the bars, and the missed list.
 *
 * @param props - The member and their week.
 * @param props.member - Whose.
 * @param props.week - Their week, from the history read.
 * @param props.showPoints - Whether the stars show.
 * @param props.hourCycle - The household's clock, for a missed chore's time.
 */
function MemberWeek({
  member,
  week,
  showPoints,
  hourCycle,
}: {
  readonly member: Member;
  readonly week: ChoreHistory["members"][number];
  readonly showPoints: boolean;
  readonly hourCycle: "h12" | "h23";
}) {
  const t = useTranslations("app.chores.history");
  const locale = useLocale();
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const when = dueWords(locale, hourCycle);
  const busiest = Math.max(1, ...week.days.map((day) => day.due));
  const extra = [
    week.anyone > 0 ? t("anyone", { count: week.anyone }) : null,
    showPoints ? t("stars", { count: week.points }) : null,
  ].filter((part) => part !== null);
  return (
    <section
      aria-label={member.name}
      className="flex flex-col overflow-hidden rounded-card border border-border bg-surface"
    >
      <div
        className="flex items-center gap-3 px-4 py-3"
        style={{
          backgroundColor: `var(--member-${member.color}-fill)`,
          color: `var(--member-${member.color}-ink)`,
        }}
      >
        <MemberAvatar
          name={member.name}
          color={member.color}
          emoji={member.avatarEmoji}
          buddy={member.buddyId ?? null}
          photoUrl={member.avatarUrl}
          decorative
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-title">{member.name}</span>
          {extra.length > 0 && <span className="text-caption font-bold">{extra.join(" · ")}</span>}
        </span>
        <span className="flex flex-col items-end">
          <span className="text-date tabular-nums">
            {week.due === 0
              ? t("noRate")
              : t("rate", { percent: Math.round((week.done / week.due) * 100) })}
          </span>
          <span className="text-caption font-bold">
            {t("count", { done: week.done, due: week.due })}
          </span>
        </span>
      </div>
      <ol aria-label={t("byDay")} className="flex items-end gap-2.5 px-4 pt-3 pb-1">
        {week.days.map((day) => {
          const label = weekday.format(day.date.toZonedDateTime("UTC").epochMilliseconds);
          return (
            <li
              key={day.date.toString()}
              aria-label={t("dayBar", { day: label, done: day.done, due: day.due })}
              className="flex flex-1 flex-col items-center gap-1"
            >
              <span
                aria-hidden
                className="flex w-full items-end overflow-hidden rounded-md bg-surface-muted"
                style={{ height: `${String(Math.round((day.due / busiest) * BAR_HEIGHT))}px` }}
              >
                <span
                  className="w-full"
                  style={{
                    height:
                      day.due === 0 ? 0 : `${String(Math.round((day.done / day.due) * 100))}%`,
                    backgroundColor: `var(--member-${member.color}-accent)`,
                  }}
                />
              </span>
              <span aria-hidden className="text-caption font-bold text-text-muted">
                {label}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-col gap-1 px-4 pt-2 pb-3">
        <h3 className="text-caption font-extrabold tracking-wide text-text-muted uppercase">
          {t("missed")}
        </h3>
        {week.missed.length === 0 ? (
          <p className="text-body text-text-muted">{t("nothingMissed")}</p>
        ) : (
          <ul className="flex flex-col">
            {week.missed.map((entry) => (
              <li
                key={`${entry.choreId}/${entry.date.toString()}/${entry.time ?? ""}`}
                className="text-body font-semibold"
              >
                {entry.emoji === null ? "" : `${entry.emoji} `}
                {t("missedItem", { title: entry.title, when: when(entry.date, entry.time) })}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** The page: a week at a time from the household's week start, a card per member, two across from `md` up. App only. */
export function HistoryPage() {
  const t = useTranslations("app.chores.history");
  useDocumentTitle(t("title"));
  const locale = useLocale();
  const household = useHousehold();
  const timeZone = household.data?.timezone ?? "UTC";
  const today = useNow(timeZone).toPlainDate();
  const hourCycle = household.data?.timeFormat === "h24" ? "h23" : "h12";
  // How many weeks back from this one; the week itself follows the household's week start as it loads or changes.
  const [back, setBack] = useState(0);
  const week = pagedWeek(today, household.data?.weekStart ?? 0, back);
  const history = useChoreHistory(week.start, week.end);
  const members = useMembers();
  const pointsOn = usePointsOn();
  const range = weekRange(locale, week);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          onClick={() => {
            goBack(screenPath("app", "chores"));
          }}
        >
          <ChevronLeftIcon />
          {t("back")}
        </Button>
        <h2 className="flex-1 text-title">{t("title")}</h2>
        <IconButton
          label={t("previous")}
          variant="outline"
          onClick={() => {
            setBack(back + 1);
          }}
        >
          <ChevronLeftIcon />
        </IconButton>
        <span aria-live="polite" className="text-body font-extrabold">
          {range}
        </span>
        <IconButton
          label={t("next")}
          variant="outline"
          focusableWhenDisabled
          disabled={back === 0}
          onClick={() => {
            setBack(back - 1);
          }}
        >
          <ChevronRightIcon />
        </IconButton>
      </div>
      {history.data === undefined ? (
        history.isPending ? (
          <LoadingPanels label={t("loading")} panels={2} />
        ) : (
          <p role="status" className="text-body text-text-muted">
            {t("unavailable")}
          </p>
        )
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {history.data.members.map((entry) => {
            const member = members.data?.find((candidate) => candidate.id === entry.memberId);
            return member === undefined ? null : (
              <MemberWeek
                key={entry.memberId}
                member={member}
                week={entry}
                showPoints={pointsOn}
                hourCycle={hourCycle}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
