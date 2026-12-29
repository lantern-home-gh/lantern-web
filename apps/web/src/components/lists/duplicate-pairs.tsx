// duplicate-pairs.tsx: Possibly the same, the pairs of products Lantern's rules or the AI found close, each with a
// choice of which to keep and Not the same; the Products page shows it, and the gallery draws it.
"use client";

import type { Aisle, ProductPair } from "@app/shared";
import { useTranslations } from "next-intl";
import { LIST_CARD } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import { usePressed } from "@/lib/use-pressed";

export interface DuplicatePairsProps {
  readonly pairs: readonly ProductPair[];
  /** A category's name, from its code. */
  readonly categoryName: (category: Aisle) => string;
  /** Merges the pair into the product kept. */
  readonly onKeep: (pair: ProductPair, into: string) => void;
  /** Keeps the two apart for good. */
  readonly onNotSame: (pair: ProductPair) => void;
  /** While a decision is being sent, the buttons wait. */
  readonly busy?: boolean;
}

/**
 * The pairs waiting, as a list of cards: each product's name, category, and how many items and recipe lines name it,
 * then Keep for either and Not the same. Keeping one merges the other into it.
 *
 * @param props - The pairs, the category names, and what the buttons do.
 * @returns The section, or nothing without pairs.
 */
export function DuplicatePairs(props: DuplicatePairsProps) {
  const { pairs, categoryName, onKeep, onNotSame, busy = false } = props;
  const t = useTranslations("app.lists.products.duplicates");
  const press = usePressed(busy);
  if (pairs.length === 0) return null;
  return (
    <section aria-labelledby="products-duplicates" className="flex flex-col gap-2">
      <h2
        id="products-duplicates"
        className="text-caption font-extrabold tracking-wide text-text-muted uppercase"
      >
        {t("title")}
      </h2>
      <p className="text-body text-text-muted">{t("description")}</p>
      <ul className={LIST_CARD}>
        {pairs.map((pair) => (
          <li key={pair.id} className="flex flex-col gap-2 px-4 py-3">
            <ul className="flex flex-col gap-1">
              {pair.products.map((product) => (
                <li key={product.id} className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-semibold">{product.name}</span>
                  <span className="text-caption text-text-muted">
                    {product.category === null
                      ? t("uses", { count: product.uses })
                      : t("usesIn", {
                          count: product.uses,
                          category: categoryName(product.category),
                        })}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              {pair.products.map((product) => (
                <Button
                  key={product.id}
                  size="sm"
                  {...press(`${pair.id}/${product.id}`, () => {
                    onKeep(pair, product.id);
                  })}
                >
                  {t("keep", { name: product.name })}
                </Button>
              ))}
              <Button
                size="sm"
                variant="outline"
                aria-label={t("notSameFor", {
                  first: pair.products[0].name,
                  second: pair.products[1].name,
                })}
                {...press(`${pair.id}/not-same`, () => {
                  onNotSame(pair);
                })}
              >
                {t("notSame")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
