// routine-list.tsx: every routine under All chores, paused ones too, each with whose it is, its window, its days in
// words, and its steps, and Add routine for those who may.
"use client";

import { Temporal, type Routine, type ScheduleForm } from "@app/shared";
import { PlusIcon, SunriseIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { scheduleWords } from "@/components/chores/schedule-words";
import { Button } from "@/components/ui/button";
import { useHousehold, useMembers, useRoutines } from "@/lib/queries";

/**
 * A routine's days as the schedule picker words them: every day, every weekday, or the days named.
 *
 * @param days - Temporal's weekdays.
 * @returns The schedule they make.
 */
function daysForm(days: readonly number[]): ScheduleForm {
  if (days.length === 7) return { kind: "daily", every: 1 };
  if (days.join() === "1,2,3,4,5") return { kind: "weekdays" };
  return { kind: "weekly", every: 1, days };
}

/**
 * The list, in the order the routines were made, under its own heading.
 *
 * @param props - What a press does.
 * @param props.onOpen - Called with a routine's id when it's pressed; none leaves the rows as text.
 * @param props.onAdd - Called by Add routine; none leaves it out.
 */
export function RoutineList({
  onOpen,
  onAdd,
}: {
  readonly onOpen?: (routineId: string) => void;
  readonly onAdd?: () => void;
}) {
  const t = useTranslations("app.chores.routines");
  const words = useTranslations("chores.schedule");
  const locale = useLocale();
  const household = useHousehold();
  const routines = useRoutines();
  const members = useMembers();
  const hourCycle = household.data?.timeFormat === "h24" ? "h23" : "h12";
  const clock = (time: string) =>
    Temporal.PlainTime.from(time).toLocaleString(locale, {
      hour: "numeric",
      minute: "2-digit",
      hourCycle,
    });
  const row = (routine: Routine): ReactNode => (
    <>
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-muted"
      >
        <SunriseIcon className="size-5" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-body font-bold">{routine.name}</span>
        <span className="text-caption text-text-muted">
          {t("details", {
            name: members.data?.find((member) => member.id === routine.memberId)?.name ?? "",
            from: clock(routine.windowStart),
            until: clock(routine.windowEnd),
            days: scheduleWords(
              daysForm(routine.days),
              Temporal.PlainDate.from("2031-03-03"),
              locale,
              (key, values) => words(key, values),
            ),
            count: routine.steps.length,
          })}
        </span>
      </span>
      {!routine.active && (
        <span className="rounded-pill bg-surface-muted px-2.5 py-0.5 text-caption font-bold text-text-muted">
          {t("paused")}
        </span>
      )}
    </>
  );
  const rowClass =
    "flex w-full items-center gap-3 rounded-card border border-border bg-surface p-3 text-left";
  return (
    <section aria-labelledby="routines-heading" className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 id="routines-heading" className="flex-1 text-title">
          {t("title")}
        </h3>
        {onAdd !== undefined && (
          <Button variant="outline" onClick={onAdd}>
            <PlusIcon />
            {t("add")}
          </Button>
        )}
      </div>
      {routines.data?.length === 0 && <p className="text-body text-text-muted">{t("none")}</p>}
      <ul className="flex flex-col gap-2">
        {(routines.data ?? []).map((routine) => (
          <li key={routine.id}>
            {onOpen === undefined ? (
              <div className={rowClass}>{row(routine)}</div>
            ) : (
              <button
                type="button"
                className={`${rowClass} hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none`}
                onClick={() => {
                  onOpen(routine.id);
                }}
              >
                {row(routine)}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
