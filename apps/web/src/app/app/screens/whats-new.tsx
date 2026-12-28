// whats-new.tsx: More → What's new: every release's entry, newest first, for reading again after the sheet has closed.
"use client";

import { useTranslations } from "next-intl";
import { SettingsSection } from "@/components/settings-section";
import { WhatsNewItems } from "@/components/whats-new-sheet";
import { WHATS_NEW } from "@/lib/whats-new";
import { appPath } from "../router";
import { useWhatsNewReleases } from "../whats-new";
import { ScreenTitle } from "./screen-title";

/**
 * The page: a line on what it lists, then each release as a card headed with its version, holding its items.
 * Everyone's, the contributor's too, since it's the person's own reading, not the household's.
 *
 * @returns The page.
 */
export function WhatsNewScreen() {
  const t = useTranslations("app.whatsNew");
  const releases = useWhatsNewReleases(WHATS_NEW);
  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle title={t("title")} backTo={appPath("more")} backLabel={t("back")} />
      <p className="text-body text-text-muted">{t("intro")}</p>
      {releases.map((release) => (
        <SettingsSection key={release.version} title={release.heading}>
          <WhatsNewItems items={release.items} />
        </SettingsSection>
      ))}
    </section>
  );
}
