// use-format-quantity.ts: quantities as a list or a recipe shows them, such as "½ cup", "2–3 cloves", or "1.5 kg", in
// the page's locale with the unit's name from the messages.
"use client";

import { amountText, formatQuantity, unitCount, type UnitCode } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";

/**
 * A formatter for quantities.
 *
 * @returns A function from a quantity, the top of its range, and its unit to the text; an empty string when there is
 *   no quantity and no unit. The number and the unit are joined by a no-break space, so "4 cloves" never wraps apart.
 */
export function useFormatQuantity(): (
  qty: number | null,
  qtyMax: number | null,
  unit: UnitCode | null,
) => string {
  const locale = useLocale();
  const t = useTranslations("units");
  return (qty, qtyMax, unit) => {
    const amount = formatQuantity(qty, qtyMax, unit, locale);
    return amountText(amount, unit === null ? null : t(unit, { count: unitCount(qty, qtyMax) }));
  };
}
