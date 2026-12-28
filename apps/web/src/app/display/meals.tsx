// meals.tsx: today's meals on a display: a chip in the header that names tonight's dinner (or else the day's first
// meal) and opens the day's meals by slot, and the same list as a section of the Today panel.

// Both read the week the shell keeps warm, so they show offline too.
"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { MealsChip } from "@/components/meals/meals-chip";
import { TodaysMealsList } from "@/components/meals/todays-meals-list";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { navigate } from "@/lib/navigation";
import { titleOf, useTodaysMeals } from "@/lib/todays-meals";
import { headerMeal } from "./meals-choice";
import { displayPath } from "./router";

/**
 * The header's chip for today's meals and the list it opens, where a recipe opens on the display; nothing on a day
 * without meals.
 *
 * @param props - Whose meals.
 * @param props.memberIds - The members the display shows (DSP-2); null for everyone.
 */
export function DisplayMeals({ memberIds }: { readonly memberIds: readonly string[] | null }) {
  const t = useTranslations("display.meals");
  const { meals, rows, nameOf } = useTodaysMeals(memberIds);
  const [open, setOpen] = useState(false);
  const chosen = headerMeal(meals);
  const first = chosen?.entries[0];
  if (chosen === null || first === undefined) return null;
  const text = t("chip", {
    slot: chosen.tonight ? t("tonight") : nameOf(chosen.slot),
    meal: titleOf(first),
    more: chosen.entries.length - 1,
  });
  const count = rows.reduce((sum, row) => sum + row.meals.length, 0);
  return (
    <>
      <MealsChip
        text={text}
        count={count}
        label={t("label", { text, count })}
        onClick={() => {
          setOpen(true);
        }}
      />
      <ResponsiveDialog open={open} onOpenChange={setOpen} className="sm:max-w-md">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle className="text-title">{t("title")}</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>
          <TodaysMealsList
            rows={rows}
            tonightLabel={t("tonight")}
            openLabel={t("openRecipe")}
            onOpenRecipe={(id) => {
              setOpen(false);
              navigate(displayPath("meals", "recipes", id));
            }}
          />
        </ResponsiveDialogBody>
      </ResponsiveDialog>
    </>
  );
}

/**
 * Today's meals as a section of the Today panel, tonight's dinner marked; nothing on a day without meals.
 *
 * @param props - Whose meals.
 * @param props.memberIds - The members the display shows (DSP-2); null for everyone.
 */
export function TodaysMealsSection({
  memberIds,
}: {
  readonly memberIds: readonly string[] | null;
}) {
  const t = useTranslations("display.meals");
  const { rows } = useTodaysMeals(memberIds);
  if (rows.length === 0) return null;
  return (
    <section aria-label={t("title")} className="flex flex-col gap-3">
      <h3 className="text-body font-semibold text-text-muted">{t("title")}</h3>
      <div className="rounded-card border bg-card p-3">
        <TodaysMealsList rows={rows} tonightLabel={t("tonight")} />
      </div>
    </section>
  );
}
