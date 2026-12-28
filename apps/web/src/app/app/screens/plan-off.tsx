// plan-off.tsx: what a screen or Settings section shows in place of what the household's hosted plan leaves out:
// a PlanNotice in the feature's words, with the upgrade link for admins while the household has one.
"use client";

import type { PlanFeature } from "@app/shared";
import { useTranslations } from "next-intl";
import { PlanNotice } from "@/components/plan-notice";
import { useHousehold, useMe } from "@/lib/queries";

/**
 * The notice for a feature the plan leaves out. Admins get Upgrade to Lantern Full where the household has an upgrade
 * address; everyone else is told an admin can.
 *
 * @param props - Which feature.
 * @param props.feature - The feature left out.
 */
export function PlanOff({ feature }: { readonly feature: PlanFeature }) {
  const t = useTranslations("app.plan");
  const upgradeUrl = useHousehold().data?.upgradeUrl ?? null;
  const admin = useMe().data?.member?.role === "admin";
  return (
    <PlanNotice
      title={t(`${feature}.title`)}
      upgrade={admin && upgradeUrl !== null ? { label: t("upgrade"), href: upgradeUrl } : undefined}
    >
      {t(`${feature}.body`)} {admin ? null : t("askAdmin")}
    </PlanNotice>
  );
}
