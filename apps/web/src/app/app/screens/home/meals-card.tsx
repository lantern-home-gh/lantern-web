// meals-card.tsx: Home's meals card: tonight's dinner first (or else the day's first meal), with Cook for a recipe with
// steps, and the day's other meals, from the week the shells keep warm; on a display, for the members on screen.
"use client";

import type { MealEntry } from "@app/shared";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { DashboardCard } from "@/components/dashboard";
import { TonightsMeal } from "@/components/meals/tonights-meal";
import { navigate, screenPath, type Surface } from "@/lib/navigation";
import { useRecipe } from "@/lib/queries";
import { titleOf, useTodaysMeals } from "@/lib/todays-meals";
import { headerMeal } from "@/app/display/meals-choice";
import { cardPath } from "./cards";

/** Cook mode, loaded when Cook is first pressed. */
const CookMode = dynamic(
  () => import("../meals/recipes/cook-mode").then((module) => module.CookMode),
  { ssr: false },
);

/**
 * A meal's live recipe, which Cook opens.
 *
 * @param entry - The meal.
 * @returns The recipe's id, or null for free text or a deleted recipe.
 */
const recipeOf = (entry: MealEntry) =>
  entry.recipe === null || entry.recipe.deleted ? null : entry.recipe.id;

/**
 * The meals card (DASH-1): the meal the day leads with, then the others in a line, or that none is planned.
 *
 * @param props - The surface and the members it shows.
 * @param props.surface - The app or a display.
 * @param props.memberIds - The members a display shows, or null for everyone.
 */
export function MealsCard({
  surface,
  memberIds,
}: {
  readonly surface: Surface;
  readonly memberIds: readonly string[] | null;
}) {
  const t = useTranslations("app.home.meals");
  const cards = useTranslations("app.home.cards");
  const { meals, nameOf } = useTodaysMeals(memberIds);
  const chosen = headerMeal(meals);
  // Cook opens the slot's first recipe, read from the week's recipes the shells keep fetched (DSP-8).
  const recipeId = chosen?.entries.map(recipeOf).find((id) => id !== null) ?? null;
  const recipe = useRecipe(recipeId);
  const [cooking, setCooking] = useState(false);
  const [servings, setServings] = useState<number | null>(null);
  const cookable = recipe.data !== undefined && recipe.data.steps.length > 0;
  // The recipe's own page, on this surface (#1730).
  const recipeHref = recipeId === null ? null : screenPath(surface, "meals", "recipes", recipeId);
  return (
    <DashboardCard title={cards("meals")} href={cardPath(surface, "meals")}>
      {chosen === null ? (
        <p className="text-body text-text-muted">{t("empty")}</p>
      ) : (
        <TonightsMeal
          label={chosen.tonight ? t("tonight") : nameOf(chosen.slot)}
          title={chosen.entries.map(titleOf).join(", ")}
          thumbUrl={chosen.entries[0]?.recipe?.photo?.thumbUrl ?? null}
          others={
            meals.length > 1
              ? meals
                  .filter((slotMeals) => slotMeals.slot.id !== chosen.slot.id)
                  .map((slotMeals) =>
                    t("other", {
                      slot: nameOf(slotMeals.slot),
                      meals: slotMeals.entries.map(titleOf).join(", "),
                    }),
                  )
                  .join(" · ")
              : undefined
          }
          cook={
            cookable
              ? {
                  label: t("cook"),
                  onCook: () => {
                    setCooking(true);
                  },
                }
              : undefined
          }
          recipe={
            recipeHref === null
              ? undefined
              : {
                  label: t("recipe"),
                  href: recipeHref,
                  onOpen: () => {
                    navigate(recipeHref);
                  },
                }
          }
        />
      )}
      {recipe.data !== undefined && (
        <CookMode
          surface={surface}
          recipe={recipe.data}
          servings={servings ?? recipe.data.servings}
          onServingsChange={setServings}
          open={cooking}
          onOpenChange={setCooking}
        />
      )}
    </DashboardCard>
  );
}
