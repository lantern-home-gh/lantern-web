// todays-meals.ts: today's meals by slot for the members on screen, from the week the shells keep warm: what a
// display's header chip and Today panel show, and Home's meals card on both surfaces.
"use client";

import type { MealEntry, MealSlot } from "@app/shared";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { MEMBERS_PARAM, readVisible } from "@/app/app/header";
import { slotName } from "@/app/app/screens/meals/week";
import { shownMembers, todaysMeals } from "@/app/display/meals-choice";
import type { TodaysMealsRow } from "@/components/meals/todays-meals-list";
import { mealWeekStartFor } from "./meal-week";
import { useMealWeekView } from "./offline-meals";
import { useHousehold, useMealSlots } from "./queries";
import { useNow } from "./use-now";

/**
 * A meal's name.
 *
 * @param entry - The meal.
 * @returns Its recipe's title, or the text planned.
 */
export const titleOf = (entry: MealEntry) => entry.recipe?.title ?? entry.freeText ?? "";

/**
 * Today's meals for the members on screen: a display's members narrowed by the header's chips. The app has neither,
 * so it shows everyone's.
 *
 * @param memberIds - The members a display shows (DSP-2); null for everyone, as on the app.
 * @returns Today's meals by slot, those slots as the list's rows, and a slot's name.
 */
export function useTodaysMeals(memberIds: readonly string[] | null) {
  const kinds = useTranslations("meals.slots");
  const household = useHousehold();
  const known = household.data !== undefined;
  const timeZone = household.data?.timezone ?? "UTC";
  const now = useNow(timeZone);
  // This week by the key every reader uses, with the meal writes still waiting folded in, so a meal planned or moved
  // offline shows here as on the planner.
  const week = useMealWeekView(
    mealWeekStartFor(now.toInstant(), timeZone, household.data?.weekStart ?? 0),
    known,
  );
  const slots = useMealSlots(known);
  const today = now.toPlainDate();
  const params = useSearchParams();
  const shown = shownMembers(memberIds, readVisible(params.get(MEMBERS_PARAM)));
  const meals = todaysMeals(week.entries ?? [], slots.data ?? [], today, shown);
  const nameOf = (slot: MealSlot) => slotName(slot, (kind) => kinds(kind));
  const rows: TodaysMealsRow[] = meals.map(({ slot, entries }) => ({
    id: slot.id,
    name: nameOf(slot),
    tonight: slot.kind === "dinner",
    meals: entries.map((entry) => ({
      id: entry.id,
      title: titleOf(entry),
      recipeId: entry.recipe === null || entry.recipe.deleted ? null : entry.recipe.id,
    })),
  }));
  return { meals, rows, nameOf };
}
