// recap.tsx: the Recap page: a week's recap for each member, paged by week, shared by the app and displays.
"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { LoadingPanels } from "@/components/loading-skeletons";
import { IconButton } from "@/components/icon-button";
import { RecapCard } from "@/components/chores/recap-card";
import { Button } from "@/components/ui/button";
import { goBack, useOpener } from "@/lib/back-navigation";
import { screenPath, type Surface } from "@/lib/navigation";
import { useHousehold, useMembers, usePointsOn, useRecap } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { useDocumentTitle } from "@/lib/document-title";
import { MEMBERS_PARAM, readVisible } from "../../header";
import { pagedWeek, shownWeek, weekRange } from "./week-pages";

/**
 * The page: this week first, back a week at a time, each member who does chores in a card. On a display it follows
 * its members and the header's chips, as the Chores screen does.
 *
 * @param props - Where it's shown.
 * @param props.surface - The app or a display.
 * @param props.memberIds - The members a display shows; every one when null.
 */
export function RecapPage({
  surface,
  memberIds = null,
}: {
  readonly surface: Surface;
  readonly memberIds?: readonly string[] | null;
}) {
  const t = useTranslations("app.chores.recap");
  useDocumentTitle(t("title"));
  const locale = useLocale();
  const household = useHousehold();
  const today = useNow(household.data?.timezone ?? "UTC").toPlainDate();
  // How many weeks back from this one; the week itself follows the household's week start as it loads or changes.
  const [back, setBack] = useState(0);
  const asked = pagedWeek(today, household.data?.weekStart ?? 0, back);
  const recap = useRecap(asked.start);
  const members = useMembers();
  const pointsOn = usePointsOn();
  const params = useSearchParams();
  const chips = readVisible(params.get(MEMBERS_PARAM));
  const shown = (id: string) =>
    (memberIds === null || memberIds.includes(id)) && (chips === null || chips.has(id));
  // Opened from Rewards (at `chores/rewards`, or its old address), Back goes there, and says so; else to Chores, on the
  // day it was opened from.
  const opener = useOpener();
  const fromRewards = opener !== null && /\/rewards(?:\?|$)/u.test(opener);
  // The week the server cut, once it has answered.
  const range = weekRange(locale, shownWeek(asked, recap.data));
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          onClick={() => {
            goBack(screenPath(surface, "chores"));
          }}
        >
          <ChevronLeftIcon />
          {fromRewards ? t("backRewards") : t("back")}
        </Button>
        <h2 className="flex-1 text-title">{t("title")}</h2>
        <IconButton
          label={t("previous")}
          variant="outline"
          onClick={() => {
            setBack(back + 1);
          }}
        >
          <ChevronLeftIcon />
        </IconButton>
        <span aria-live="polite" className="text-body font-extrabold">
          {range}
        </span>
        <IconButton
          label={t("next")}
          variant="outline"
          focusableWhenDisabled
          disabled={back === 0}
          onClick={() => {
            setBack(back - 1);
          }}
        >
          <ChevronRightIcon />
        </IconButton>
      </div>
      {recap.data === undefined ? (
        recap.isPending ? (
          <LoadingPanels label={t("loading")} panels={3} />
        ) : (
          <p role="status" className="text-body text-text-muted">
            {t("unavailable")}
          </p>
        )
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {recap.data.members
            .filter((week) => shown(week.memberId))
            .map((week) => {
              const member = members.data?.find((entry) => entry.id === week.memberId);
              return member === undefined ? null : (
                <RecapCard key={week.memberId} member={member} recap={week} showPoints={pointsOn} />
              );
            })}
        </div>
      )}
    </div>
  );
}
