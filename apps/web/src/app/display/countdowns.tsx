// countdowns.tsx: the display header's countdown: the nearest one marked for displays, for the members the display
// shows, as a chip that opens the list of what's coming. Read-only: countdowns are managed in the app.
"use client";

import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useState } from "react";
import { toDate } from "@/components/calendar/time-grid";
import { CountdownChip } from "@/components/countdown-chip";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { useCountdownText, useHeaderCountdowns } from "@/lib/use-countdowns";

/**
 * The chip and its list; nothing when no countdown is marked for displays.
 *
 * @param props - Whose countdowns.
 * @param props.memberIds - The members the display shows (DSP-2); `null` for everyone.
 */
export function DisplayCountdown({ memberIds }: { readonly memberIds: readonly string[] | null }) {
  const t = useTranslations("app.countdowns");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const countdowns = useHeaderCountdowns({ display: true, memberIds });
  const text = useCountdownText();
  const [open, setOpen] = useState(false);
  const [next] = countdowns;
  if (next === undefined) return null;
  const day = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone,
  });
  return (
    <>
      <CountdownChip
        emoji={next.emoji}
        text={text(next)}
        onClick={() => {
          setOpen(true);
        }}
      />
      <ResponsiveDialog open={open} onOpenChange={setOpen} className="sm:max-w-md">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle className="text-title">{t("title")}</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>
          <ul className="flex flex-col gap-3 text-body">
            {countdowns.map((countdown) => (
              <li key={countdown.id} className="flex items-center gap-3">
                <span aria-hidden className="text-title">
                  {countdown.emoji ?? "⏳"}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-semibold">{text(countdown)}</span>
                  <span className="text-caption text-text-muted">
                    {day.format(toDate(countdown.nextDate, timeZone, 12))}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </ResponsiveDialogBody>
      </ResponsiveDialog>
    </>
  );
}
