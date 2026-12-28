// all-chores.tsx: every chore in one list, paused ones too, each with its schedule and who does it in words: where a
// chore that isn't due on the day shown is found and opened.
"use client";

import { Temporal, scheduleFromRule, type Chore } from "@app/shared";
import { ChevronLeftIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { LoadingRows } from "@/components/loading-skeletons";
import { scheduleWords } from "@/components/chores/schedule-words";
import { Button } from "@/components/ui/button";
import { goBack } from "@/lib/back-navigation";
import { screenPath, type Surface } from "@/lib/navigation";
import { useChores, useHousehold, useMembers } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/document-title";

/**
 * The list, in the order the chores were made.
 *
 * @param props - Where it is, and what a press does.
 * @param props.surface - The app or a display.
 * @param props.onOpen - Called with a chore's id when it's pressed, to open it in the editor; none leaves the rows as
 *   text, for those who can't change chores.
 */
export function AllChores({
  surface,
  onOpen,
}: {
  readonly surface: Surface;
  readonly onOpen?: (choreId: string) => void;
}) {
  const t = useTranslations("app.chores.all");
  useDocumentTitle(t("title"));
  const words = useTranslations("chores.schedule");
  const locale = useLocale();
  const household = useHousehold();
  const hourCycle = household.data?.timeFormat === "h24" ? "h23" : "h12";
  const chores = useChores();
  const members = useMembers();
  const list = new Intl.ListFormat(locale);
  const when = (chore: Chore) => {
    const form = scheduleFromRule(chore.rrule, chore.startsOn);
    const schedule =
      form === null
        ? t("customSchedule")
        : scheduleWords(form, chore.startsOn, locale, (key, values) => words(key, values));
    if (chore.dueTimes.length === 0) return schedule;
    const times = chore.dueTimes.map((time) =>
      Temporal.PlainTime.from(time).toLocaleString(locale, {
        hour: "numeric",
        minute: "2-digit",
        hourCycle,
      }),
    );
    return t("at", { schedule, times: list.format(times) });
  };
  const who = (chore: Chore) => {
    if (chore.assigneeIds.length === 0) return t("anyone");
    const names = list.format(
      chore.assigneeIds.map((id) => members.data?.find((member) => member.id === id)?.name ?? ""),
    );
    return chore.rotation === "round_robin" ? t("turns", { names }) : names;
  };
  const row = (chore: Chore): ReactNode => (
    <>
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-muted text-xl"
      >
        {chore.emoji ?? "✓"}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-body font-bold">{chore.title}</span>
        <span className="text-caption text-text-muted">
          {when(chore)} · {who(chore)}
        </span>
      </span>
      {!chore.active && (
        <span className="rounded-pill bg-surface-muted px-2.5 py-0.5 text-caption font-bold text-text-muted">
          {t("paused")}
        </span>
      )}
    </>
  );
  const rowClass =
    "flex w-full items-center gap-3 rounded-card border border-border bg-surface p-3 text-left";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          onClick={() => {
            goBack(screenPath(surface, "chores"));
          }}
        >
          <ChevronLeftIcon />
          {t("back")}
        </Button>
        <h2 className="text-title">{t("title")}</h2>
      </div>
      {chores.data === undefined ? (
        chores.isPending ? (
          <LoadingRows label={t("loading")} rows={6} circle />
        ) : (
          <p role="status" className="text-body text-text-muted">
            {t("unavailable")}
          </p>
        )
      ) : chores.data.length === 0 ? (
        <p className="text-body text-text-muted">{t("none")}</p>
      ) : (
        <ul className="flex min-h-0 flex-col gap-2 overflow-auto">
          {chores.data.map((chore) => (
            <li key={chore.id}>
              {onOpen === undefined ? (
                <div className={rowClass}>{row(chore)}</div>
              ) : (
                <button
                  type="button"
                  className={`${rowClass} hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none`}
                  onClick={() => {
                    onOpen(chore.id);
                  }}
                >
                  {row(chore)}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
