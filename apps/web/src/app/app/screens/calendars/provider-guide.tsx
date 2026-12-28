// provider-guide.tsx: the steps for getting a calendar's subscription link out of Apple Calendar, Google Calendar,
// Proton Calendar, or anywhere else, shown in Settings → Calendars → Subscribe beside the link field.
"use client";

import type { FeedProvider } from "@app/shared";
import { useTranslations } from "next-intl";

export interface ProviderGuideProps {
  readonly provider: FeedProvider;
}

/** One provider's steps, as numbered lists under an optional heading, then a note about the link's privacy. */
export function ProviderGuide({ provider }: ProviderGuideProps) {
  const t = useTranslations("app.calendars.subscribe.guides");
  const steps = (items: readonly string[]) => (
    <ol className="list-decimal pl-6">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ol>
  );
  return (
    <section aria-label={t(`${provider}.title`)} className="flex flex-col gap-3 text-body">
      {provider === "icloud" && (
        <>
          <p className="font-semibold">{t("icloud.phoneTitle")}</p>
          {steps([t("icloud.phone1"), t("icloud.phone2"), t("icloud.phone3")])}
          <p className="font-semibold">{t("icloud.macTitle")}</p>
          {steps([t("icloud.mac1"), t("icloud.mac2"), t("icloud.mac3")])}
        </>
      )}
      {provider === "google" && steps([t("google.step1"), t("google.step2"), t("google.step3")])}
      {provider === "proton" && steps([t("proton.step1"), t("proton.step2"), t("proton.step3")])}
      {provider === "other" && <p>{t("other.step1")}</p>}
      <p className="text-caption text-text-muted">{t(`${provider}.note`)}</p>
    </section>
  );
}
