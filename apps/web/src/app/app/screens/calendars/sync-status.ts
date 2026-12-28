// sync-status.ts: how a subscribed calendar's sync reads in Settings: its plain-language error with the fix, or how
// long ago it last synced.
"use client";

import {
  FEED_ERROR_CODES,
  nowInstant,
  type Calendar,
  type FeedErrorCode,
  type FeedProvider,
} from "@app/shared";
import { ApiError } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";

/**
 * The status line for a subscribed calendar.
 *
 * @returns A function from a calendar to its line, or `null` for a calendar that isn't subscribed.
 */
export function useSyncStatus(): (calendar: Calendar) => string | null {
  const t = useTranslations("app.calendars.subscription");
  const errorText = useFeedErrorText();
  const locale = useLocale();
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  return (calendar) => {
    const { subscription } = calendar;
    if (subscription === null) return null;
    if (subscription.errorCode !== null) {
      return errorText(subscription.provider, subscription.errorCode);
    }
    if (subscription.lastSyncedAt === null) return t("notYet");
    const minutes = Math.round(subscription.lastSyncedAt.until(nowInstant()).total("minutes"));
    const when =
      minutes < 60
        ? relative.format(-minutes, "minute")
        : minutes < 60 * 24
          ? relative.format(-Math.round(minutes / 60), "hour")
          : relative.format(-Math.round(minutes / (60 * 24)), "day");
    return t("synced", { when });
  };
}

/**
 * The plain-language text for a feed error: the provider's own fix where there is one ("This share link no longer
 * works. In Proton Calendar, create a new link and paste it here."), and the general text otherwise.
 *
 * @returns A function from the calendar's provider and the error's code to the text.
 */
export function useFeedErrorText(): (provider: FeedProvider, code: FeedErrorCode) => string {
  const errors = useTranslations("app.calendars.feedErrors");
  const fixes = useTranslations("app.calendars.feedFixes");
  return (provider, code) => {
    // NOTE: only some pairs have a fix of their own, so the key is checked when it's used; the cast is for
    // next-intl's typed keys, which would otherwise demand a message for every pair.
    const key = `${provider}.${code}` as Parameters<typeof fixes>[0];
    return fixes.has(key) ? fixes(key) : errors(code);
  };
}

/**
 * The feed error a failed request carries, if it is one.
 *
 * @param error - What the mutation threw.
 * @returns The code, or `null`.
 */
export function feedErrorOf(error: unknown): FeedErrorCode | null {
  if (!(error instanceof ApiError)) return null;
  const { code } = error.problem;
  return (FEED_ERROR_CODES as readonly string[]).includes(code) ? (code as FeedErrorCode) : null;
}
