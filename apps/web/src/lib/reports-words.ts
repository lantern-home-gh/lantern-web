// reports-words.ts: the words usage and error reports are offered in, the same in the setup wizard, Settings, and the
// one-time notice.
"use client";

import { useTranslations } from "next-intl";
import type { ReportsWords } from "@/components/reports/reports-choice";
import type { ReportsNoticeWords } from "@/components/reports/reports-notice";

/**
 * The choice's words: what a report carries and never carries, the privacy link, the switch, and the free plan's.
 *
 * @returns The words.
 */
export function useReportsWords(): ReportsWords {
  const t = useTranslations("reports");
  return {
    sendsTitle: t("sendsTitle"),
    sends: [t("sends.screens"), t("sends.errors"), t("sends.context")],
    neverTitle: t("neverTitle"),
    never: [t("never.people"), t("never.place"), t("never.records")],
    privacy: t("privacy"),
    switchLabel: t("switch"),
    alwaysOn: t("alwaysOn"),
    upgrade: t("upgrade"),
  };
}

/**
 * The one-time notice's words, with the choice's.
 *
 * @returns The words.
 */
export function useReportsNoticeWords(): ReportsNoticeWords {
  const t = useTranslations("reports.notice");
  return {
    ...useReportsWords(),
    title: t("title"),
    lead: t("lead"),
    send: t("send"),
    dontSend: t("dontSend"),
    failed: t("failed"),
  };
}
