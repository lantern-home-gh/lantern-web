// plan-ahead.ts: Meals' Plan ahead: the next week still to plan, from the server or offline from the weeks the device
// has kept, and the device's own choice to open Meals on that week.

// MEAL-9 (#1918; docs/decisions/1918-plan-ahead.md). The server reads up to eight weeks ahead in one query
// (`GET /meal-plan/next-unplanned`); offline, `weekToPlan` runs over the weeks this device has cached, which leave out
// hidden slots as every meal read does, and an unknown week ends the search, so Meals stays on this week.
"use client";

import {
  apiFetch,
  nextUnplannedWeekSchema,
  weekToPlan,
  type MealWeek,
  type Temporal,
} from "@app/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { queryKeys } from "./query-keys";

/** Where the device keeps its choice to open Meals on the week to plan. */
const OPEN_KEY = "lantern.meals.open-on-week-to-plan";

/**
 * The week to plan from the weeks this device has kept.
 *
 * @param thisWeek - This week's first day.
 * @param keptWeek - A kept week by its first day, or undefined for one not kept.
 * @returns The first kept week with no meal, or null where an unkept week comes first.
 */
export function keptWeekToPlan(
  thisWeek: Temporal.PlainDate,
  keptWeek: (start: Temporal.PlainDate) => Pick<MealWeek, "entries"> | undefined,
): Temporal.PlainDate | null {
  return weekToPlan(thisWeek, (week) => {
    const kept = keptWeek(week);
    return kept === undefined ? undefined : kept.entries.length > 0;
  });
}

/**
 * The next week still to plan: the server's answer, or while it can't be had, the one the kept weeks show.
 *
 * @param thisWeek - This week's first day, by the household's week start.
 * @param enabled - False until the household is known.
 * @returns The week's first day, or null while it isn't known.
 */
export function useWeekToPlan(thisWeek: Temporal.PlainDate, enabled: boolean) {
  const client = useQueryClient();
  const served = useQuery({
    queryKey: queryKeys.mealPlan.nextUnplanned,
    queryFn: async ({ signal }) =>
      (await apiFetch(nextUnplannedWeekSchema, "/meal-plan/next-unplanned", { signal })).week,
    enabled,
  });
  if (served.data !== undefined) return served.data;
  if (!enabled) return null;
  return keptWeekToPlan(thisWeek, (week) =>
    client.getQueryData<MealWeek>(queryKeys.mealPlan.week(week.toString())),
  );
}

/**
 * Whether this device opens Meals on the week to plan.
 *
 * @param storage - Where it's kept; the browser's localStorage by default.
 * @returns The choice; off when it's never been set or storage can't be read.
 */
export function readOpenOnWeekToPlan(storage?: Pick<Storage, "getItem">): boolean {
  try {
    return (storage ?? localStorage).getItem(OPEN_KEY) === "on";
  } catch {
    return false;
  }
}

/**
 * Keeps the choice, where storage allows.
 *
 * @param on - Whether to open Meals on the week to plan.
 * @param storage - Where it's kept; the browser's localStorage by default.
 * Side effects: writes or removes the key in localStorage; a refusal is ignored.
 */
export function writeOpenOnWeekToPlan(
  on: boolean,
  storage?: Pick<Storage, "setItem" | "removeItem">,
): void {
  try {
    const store = storage ?? localStorage;
    if (on) store.setItem(OPEN_KEY, "on");
    else store.removeItem(OPEN_KEY);
  } catch {
    // Storage refused, as in a private window: the choice lasts for this visit only.
  }
}

/**
 * The device's choice to open Meals on the week to plan, kept as it changes.
 *
 * @returns The choice and its setter.
 */
export function useOpenOnWeekToPlan(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => readOpenOnWeekToPlan());
  return [
    on,
    (next) => {
      setOn(next);
      writeOpenOnWeekToPlan(next);
    },
  ];
}
