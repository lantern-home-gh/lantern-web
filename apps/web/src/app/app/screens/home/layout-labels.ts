// layout-labels.ts: the words of a Home layout's editor in Settings, the household's and a display's alike, from
// Customise's messages.
"use client";

import type { DashboardCard } from "@app/shared";
import { useTranslations } from "next-intl";
import type { LayoutSettingsProps } from "@/components/layout-settings";

/**
 * `LayoutSettings`' words and card names, as Customise words them.
 *
 * @returns The labels and the card names.
 */
export function useLayoutLabels(): {
  readonly labels: LayoutSettingsProps["labels"];
  readonly nameOf: (card: DashboardCard) => string;
} {
  const t = useTranslations("app.home.customise");
  const cards = useTranslations("app.home.cards");
  return {
    nameOf: (card) => cards(card),
    labels: {
      grid: t("list"),
      handle: (name) => t("handle", { name }),
      show: (name) => t("show", { name }),
      up: (name) => t("up", { name }),
      down: (name) => t("down", { name }),
      hidden: t("hidden"),
      place: (values) => t("place", values),
      scale: t("scale"),
      scaleValue: (value) => t("scaleValue", { value }),
      cardHint: t("cardHint"),
      portrait: t("portrait"),
      fallback: t("fallback"),
    },
  };
}
