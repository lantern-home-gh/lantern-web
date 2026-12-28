// bill-words.ts: the words the merchant combobox and a bill's parts speak, the same in quick add and the editor.
"use client";

import { useTranslations } from "next-intl";
import type { BillPartsProblem } from "@/components/budget/bill-parts";
import type { BillPartsWords } from "@/components/budget/bill-parts-editor";
import type { MerchantComboboxWords } from "@/components/budget/merchant-combobox";

/**
 * The combobox's and the parts editor's words, and a bill's problems worded.
 *
 * @returns The words.
 */
export function useBillWords(): {
  readonly merchant: MerchantComboboxWords;
  readonly parts: BillPartsWords;
  readonly problem: (problem: "amount" | BillPartsProblem) => string;
} {
  const t = useTranslations("app.budget.bill");
  const kinds = useTranslations("app.budget.editor.kinds");
  return {
    merchant: {
      label: t("merchant"),
      placeholder: t("merchantPlaceholder"),
      newMerchant: (name) => t("newMerchant", { name }),
      suggested: t("suggested"),
      recent: t("recent"),
    },
    parts: {
      category: t("category"),
      categories: t("categories"),
      chooseCategory: t("chooseCategory"),
      partCategory: (row) => t("partCategory", { row }),
      partAmount: (row) => t("partAmount", { row }),
      removePart: (row) => t("removePart", { row }),
      splitByCategory: t("splitByCategory"),
      left: (amount) => t("left", { amount }),
      over: (amount) => t("over", { amount }),
      kind: (kind) => kinds(kind),
    },
    problem: (problem) => t(`problems.${problem}`),
  };
}
