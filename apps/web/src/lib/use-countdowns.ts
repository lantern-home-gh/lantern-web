// use-countdowns.ts: countdowns as headers and lists show them: the days left from today in the household's zone,
// worded through the messages ("Beach in 12 days", "Beach tomorrow"), and the nearest ones for a surface.
"use client";

import { daysUntil, type Countdown } from "@app/shared";
import { useTimeZone, useTranslations } from "next-intl";
import { useCountdowns } from "./queries";
import { useNow } from "./use-now";

/**
 * The words for a countdown, from its next date and today, so the count turns over at midnight without a refetch.
 *
 * @returns A function from a countdown to its title with the time left.
 */
export function useCountdownText(): (countdown: Countdown) => string {
  const t = useTranslations("app.countdowns");
  const now = useNow(useTimeZone() ?? "UTC");
  const today = now.toPlainDate();
  return (countdown) =>
    t("left", { title: countdown.title, days: daysUntil(today, countdown.nextDate) });
}

/**
 * The countdowns a header shows, soonest first.
 *
 * @param options - Which ones.
 * @param options.display - On a display, only those marked for displays.
 * @param options.memberIds - On a display showing some members (DSP-2), only theirs and those for no one; `null` for
 *   everyone.
 * @returns The countdowns.
 */
export function useHeaderCountdowns({
  display,
  memberIds,
}: {
  display: boolean;
  memberIds: readonly string[] | null;
}): Countdown[] {
  const countdowns = useCountdowns();
  return (countdowns.data ?? []).filter(
    (countdown) =>
      (!display || countdown.showOnDisplay) &&
      (memberIds === null ||
        countdown.memberIds.length === 0 ||
        countdown.memberIds.some((id) => memberIds.includes(id))),
  );
}
