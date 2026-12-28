// today-panel.tsx: the Today side panel: an optional narrow column beside the calendar on a landscape display, off by
// default, made of sections that modules contribute as they ship.

// Countdowns, today's meals, to-dos due today and overdue, then each member's chores.
"use client";

import { useLocale, useTimeZone, useTranslations } from "next-intl";
import type { ComponentType } from "react";
import { toDate } from "@/components/calendar/time-grid";
import { useCountdownText, useHeaderCountdowns } from "@/lib/use-countdowns";
import { TodaysChoresSection } from "./chores";
import { TodaysMealsSection } from "./meals";
import { TodaysTodosSection } from "./todos";

/** What a section is given: the members the display shows (DSP-2), or `null` for everyone. */
export interface TodaySectionProps {
  readonly memberIds: readonly string[] | null;
}

/** The sections, top to bottom. A module adds its own here; one with nothing to show renders nothing. */
const SECTIONS: readonly {
  readonly key: string;
  readonly Section: ComponentType<TodaySectionProps>;
}[] = [
  { key: "countdowns", Section: CountdownsSection },
  { key: "meals", Section: TodaysMealsSection },
  { key: "todos", Section: TodaysTodosSection },
  { key: "chores", Section: TodaysChoresSection },
];

/**
 * The panel.
 *
 * @param props - Whose things it shows.
 * @param props.memberIds - The members the display shows; `null` for everyone.
 * @param props.className - Placement, from the shell.
 */
export function TodayPanel({
  memberIds,
  className,
}: TodaySectionProps & { readonly className?: string }) {
  const t = useTranslations("display.today");
  return (
    <aside aria-label={t("title")} className={className}>
      <h2 className="text-title">{t("title")}</h2>
      {SECTIONS.map(({ key, Section }) => (
        <Section key={key} memberIds={memberIds} />
      ))}
    </aside>
  );
}

/** The next countdowns marked for displays, each with its emoji, the time left, and its day. */
function CountdownsSection({ memberIds }: TodaySectionProps) {
  const t = useTranslations("display.today");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const countdowns = useHeaderCountdowns({ display: true, memberIds });
  const text = useCountdownText();
  const day = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone,
  });
  return (
    <section aria-label={t("countdowns")} className="flex flex-col gap-3">
      <h3 className="text-body font-semibold text-text-muted">{t("countdowns")}</h3>
      {countdowns.length === 0 ? (
        <p className="text-body text-text-muted">{t("noCountdowns")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {countdowns.slice(0, 5).map((countdown) => (
            <li
              key={countdown.id}
              className="flex items-center gap-3 rounded-card border bg-card p-3"
            >
              <span aria-hidden className="text-title">
                {countdown.emoji ?? "⏳"}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-body font-semibold">{text(countdown)}</span>
                <span className="text-caption text-text-muted">
                  {day.format(toDate(countdown.nextDate, timeZone, 12))}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
