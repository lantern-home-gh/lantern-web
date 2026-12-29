// split-names.tsx: Possibly two things, the products whose names Lantern's rules read as several things without being
// sure, each with Split and Keep as one; the Products page shows it, and the gallery draws it.
"use client";

import { joinParts, type Aisle, type ProductSplit } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { LIST_CARD } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import { usePressed } from "@/lib/use-pressed";

export interface SplitNamesProps {
  readonly splits: readonly ProductSplit[];
  /** A category's name, from its code. */
  readonly categoryName: (category: Aisle) => string;
  /** Splits the product into its parts. */
  readonly onSplit: (split: ProductSplit) => void;
  /** Keeps the name whole for good. */
  readonly onKeep: (split: ProductSplit) => void;
  /** While a decision is being sent, the buttons wait. */
  readonly busy?: boolean;
}

/**
 * The names waiting, as a list of cards: the product's name, category, and how many items and recipe lines name it,
 * the parts it would split into, joined as the locale joins a list ("salt, pepper, and oregano" or "butter or
 * margarine"), then Split and Keep as one.
 *
 * @param props - The names, the category names, and what the buttons do.
 * @returns The section, or nothing without names.
 */
export function SplitNames(props: SplitNamesProps) {
  const { splits, categoryName, onSplit, onKeep, busy = false } = props;
  const t = useTranslations("app.lists.products.splits");
  const press = usePressed(busy);
  const locale = useLocale();
  if (splits.length === 0) return null;
  return (
    <section aria-labelledby="products-splits" className="flex flex-col gap-2">
      <h2
        id="products-splits"
        className="text-caption font-extrabold tracking-wide text-text-muted uppercase"
      >
        {t("title")}
      </h2>
      <p className="text-body text-text-muted">{t("description")}</p>
      <ul className={LIST_CARD}>
        {splits.map((split) => {
          const parts = joinParts(split.parts, split.joiner, locale);
          return (
            <li key={split.id} className="flex flex-col gap-2 px-4 py-3">
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-semibold">{split.name}</span>
                <span className="text-caption text-text-muted">
                  {split.category === null
                    ? t("uses", { count: split.uses })
                    : t("usesIn", { count: split.uses, category: categoryName(split.category) })}
                </span>
                <span className="text-caption text-text-muted">
                  {split.joiner === "or" ? t("choice", { parts }) : t("parts", { parts })}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  aria-label={t("splitFor", { name: split.name })}
                  {...press(`split/${split.id}`, () => {
                    onSplit(split);
                  })}
                >
                  {t("split")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={t("keepFor", { name: split.name })}
                  {...press(`keep/${split.id}`, () => {
                    onKeep(split);
                  })}
                >
                  {t("keep")}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
