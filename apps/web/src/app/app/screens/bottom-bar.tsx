// bottom-bar.tsx: More → Bottom bar: this device's choice of the four screens in the phone's bottom bar before More
// (docs/decisions/1655-choose-bar-tabs.md), applied as each one changes.
"use client";

import type { MeResponse } from "@app/shared";
import { useTranslations } from "next-intl";
import { FocusableButton } from "@/components/focusable-button";
import { SelectField } from "@/components/select-field";
import { useBudgetOn, usePlanOffers } from "@/lib/plan";
import { setBarChoice, useBarChoice } from "../bottom-bar-choice";
import {
  barChoices,
  chooseTab,
  DEFAULT_CHOICE,
  shownChoice,
  type BarChoice,
} from "../bottom-bar-items";
import { appPath } from "../router";
import { ScreenTitle } from "./screen-title";

/**
 * The page: a select for each of the bar's four places, from the screens the person may open, and the way back to the
 * usual four. A change applies at once, so the bar at the foot of the page shows it.
 *
 * @param props - Who is signed in.
 * @param props.me - The signed-in person, whose role decides the screens to choose from.
 * Side effects: keeps the choice on this device (`setBarChoice`, localStorage).
 */
export function BottomBarScreen({ me }: { readonly me: MeResponse }) {
  const t = useTranslations("app.bottomBarTabs");
  const names = useTranslations("app.sidebar");
  const available = barChoices(me.member?.role, useBudgetOn(), usePlanOffers("photos"));
  const tabs = shownChoice(useBarChoice(), available);
  const usual = tabs.every((tab, place) => tab === DEFAULT_CHOICE[place]);
  const options = available.map((tab) => ({ value: tab, label: names(tab) }));
  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle title={t("title")} backTo={appPath("more")} backLabel={t("back")} />
      <p className="text-body text-text-muted">{t("intro")}</p>
      <div className="flex flex-col gap-3">
        {tabs.map((tab, place) => (
          <SelectField<BarChoice>
            // eslint-disable-next-line @eslint-react/no-array-index-key -- a select per place, which stays as its screen changes
            key={place}
            label={t("place", { place: place + 1 })}
            value={tab}
            options={options}
            onValueChange={(next) => {
              setBarChoice(chooseTab(tabs, place, next));
            }}
          />
        ))}
      </div>
      {/* Kept while the usual four show, as unavailable, so the focus stays on it after it's pressed. */}
      <FocusableButton
        variant="outline"
        className="self-start"
        disabled={usual}
        onClick={() => {
          setBarChoice(null);
        }}
      >
        {t("reset")}
      </FocusableButton>
    </section>
  );
}
