// reports-section.tsx: Settings → Household's Usage and error reports: the switch, or on the free plan the words that
// reports are always sent, with Upgrade; hidden while the install sends reports nowhere.

// TEL-1 (#1872, SPEC Section 6.21). Its own section after the household's form, saved as it's switched, apart from
// the form's Save, since the server stores when it was answered.
"use client";

import type { Household } from "@app/shared";
import { useTranslations } from "next-intl";
import { ReportsChoice } from "@/components/reports/reports-choice";
import { useReportsWords } from "@/lib/reports-words";
import { useSetReports } from "@/lib/reports-writes";

/**
 * The section, for an admin.
 *
 * @param props - The section.
 * @param props.household - The household, with its reports setting.
 */
export function ReportsSection({ household }: { readonly household: Household }) {
  const t = useTranslations("reports");
  const words = useReportsWords();
  const set = useSetReports();
  const { reports } = household;
  if (!reports?.available) return null;
  return (
    <section aria-labelledby="reports-section" className="flex flex-col gap-4">
      <h2 id="reports-section" className="text-title">
        {t("title")}
      </h2>
      <ReportsChoice
        words={words}
        mode={reports.alwaysOn ? "always" : "ask"}
        // A household that hasn't answered yet sends nothing; its switch shows the choice it would make.
        on={reports.on}
        onChange={(on) => {
          set.mutate({ on });
        }}
        upgradeUrl={household.upgradeUrl}
        pending={set.isPending}
      />
      {set.isError && (
        <p role="alert" className="text-caption text-member-coral-ink">
          {t("failed")}
        </p>
      )}
    </section>
  );
}
