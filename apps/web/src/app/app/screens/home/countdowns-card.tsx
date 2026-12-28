// countdowns-card.tsx: Home's countdowns card: the next few countdowns, soonest first, with how long is left; on a
// display, those marked for displays for the members on screen.
"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { shownMembers } from "@/app/display/meals-choice";
import { DashboardCard } from "@/components/dashboard";
import { useCardRows } from "@/components/dashboard-grid";
import type { Surface } from "@/lib/navigation";
import { useCountdownText, useHeaderCountdowns } from "@/lib/use-countdowns";
import { MEMBERS_PARAM, readVisible } from "../../header";
import { countdownsShown, cutTo } from "./capacity";
import { cardPath } from "./cards";

/**
 * The countdowns card (DASH-1). A display has no Countdowns tab, so there its title opens nothing.
 *
 * @param props - The surface and the members it shows.
 * @param props.surface - The app or a display.
 * @param props.memberIds - The members a display shows, or null for everyone; a display's header chips narrow them.
 */
export function CountdownsCard({
  surface,
  memberIds,
}: {
  readonly surface: Surface;
  readonly memberIds: readonly string[] | null;
}) {
  const t = useTranslations("app.home.countdowns");
  const cards = useTranslations("app.home.cards");
  const home = useTranslations("app.home");
  const params = useSearchParams();
  const shown = shownMembers(memberIds, readVisible(params.get(MEMBERS_PARAM)));
  // As many as the card's rows hold: three at its starting two (#1799).
  const { shown: next, more } = cutTo(
    useHeaderCountdowns({ display: surface === "display", memberIds: shown }),
    countdownsShown(useCardRows("countdowns")),
  );
  const text = useCountdownText();
  return (
    <DashboardCard title={cards("countdowns")} href={cardPath(surface, "countdowns")}>
      {next.length === 0 ? (
        <p className="text-body text-text-muted">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {next.map((countdown) => (
            <li key={countdown.id} className="flex items-center gap-2.5 text-body font-bold">
              <span aria-hidden className="text-lg leading-none">
                {countdown.emoji ?? "⏳"}
              </span>
              {text(countdown)}
            </li>
          ))}
          {more > 0 && (
            <li className="text-body font-semibold text-text-muted">
              {home("more", { count: more })}
            </li>
          )}
        </ul>
      )}
    </DashboardCard>
  );
}
