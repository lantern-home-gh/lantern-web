// budget-money.ts: the household's money settings for the budget's screens: its currency and locale, as one value the
// shared money helpers take.
"use client";

import { currencyForLocale, type MoneyLocale } from "@app/shared";
import { useHousehold } from "./queries";

/**
 * The currency and locale budget amounts are written and read in (BUD-2): the household's stored currency, else the
 * one its locale suggests, as the server fixes it the first time the budget is turned on.
 *
 * @returns The money locale; English and US dollars until the household loads.
 */
export function useBudgetMoney(): MoneyLocale {
  const household = useHousehold().data;
  const locale = household?.locale ?? "en";
  return { locale, currency: household?.settings.budgetCurrency ?? currencyForLocale(locale) };
}
