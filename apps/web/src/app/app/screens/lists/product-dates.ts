// product-dates.ts: a product's last bought and last used in the household's words and time zone, for the Products
// page and a grocery item's editor.
"use client";

import { Temporal, type Product } from "@app/shared";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { productDates } from "./products-view";

/**
 * Words for a product's dates ("Bought yesterday · Used 3 days ago"), on the household's clock.
 *
 * @returns A function from a product to its line.
 */
export function useProductDates(): (
  product: Pick<Product, "lastBoughtAt" | "lastUsedOn">,
) => string {
  const t = useTranslations("app.lists.products");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const today = Temporal.Now.plainDateISO(timeZone);
  return (product) =>
    productDates(product, today, timeZone, locale, {
      bought: (when) => t("bought", { when }),
      neverBought: t("neverBought"),
      used: (when) => t("used", { when }),
      neverUsed: t("neverUsed"),
    });
}
