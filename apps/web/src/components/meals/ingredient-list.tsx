// ingredient-list.tsx: a recipe's ingredients, scaled to the servings chosen, in their sections, each with its amount
// and unit as one piece in a column of their own (½ cup, 400 g), then the name (its product's) and note.
"use client";

import type { Ingredient } from "@app/shared";
import { useLocale } from "next-intl";
import { Amount } from "@/components/amount";
import { useFormatQuantity } from "@/lib/use-format-quantity";
import { scaledIngredient, scaledLineName, sectionsOf } from "./ingredient-lines";

export interface IngredientListProps {
  readonly ingredients: readonly Ingredient[];
  /** The servings chosen over the recipe's own; 1 shows the recipe as written. */
  readonly factor: number;
  /** The products' names by id (LST-10), which lines show; none shows their own. */
  readonly productNames?: ReadonlyMap<string, string>;
  /** The sections' heading level, one below the heading over the list: h4 under a recipe's h3 Ingredients. */
  readonly sectionHeading?: "h3" | "h4";
}

/**
 * The ingredients as lists, one per section, the section's name over its list. Every line is a row of one grid, so
 * the amount column is as wide as the widest amount and every name starts at the same place, across sections too.
 */
export function IngredientList({
  ingredients,
  factor,
  productNames = new Map(),
  sectionHeading: SectionHeading = "h4",
}: IngredientListProps) {
  const format = useFormatQuantity();
  const locale = useLocale();
  return (
    <div className="grid grid-cols-[minmax(4.5rem,max-content)_minmax(0,1fr)] gap-x-4">
      {sectionsOf(ingredients).map((group, index) => (
        <div
          key={`${group.section ?? ""}-${String(index)}`}
          className="col-span-2 grid grid-cols-subgrid"
        >
          {group.section !== null && (
            <SectionHeading className="col-span-2 pt-3 pb-1 text-caption font-extrabold tracking-wide text-text-muted uppercase">
              {group.section}
            </SectionHeading>
          )}
          <ul className="col-span-2 grid grid-cols-subgrid">
            {group.lines.map((line, at) => {
              const scaled = scaledIngredient(line, factor);
              const amount = format(scaled.qty, scaled.qtyMax, scaled.unit);
              return (
                <li
                  key={`${line.text}-${String(at)}`}
                  className="col-span-2 grid grid-cols-subgrid border-b border-border py-2.5 text-body"
                >
                  <Amount text={amount} variant="column" />
                  {amount === "" ? (
                    // No amount to scale ("Salt to taste"): the line as written, in the names' column.
                    <span className="col-start-2">{line.text}</span>
                  ) : (
                    <span>
                      {scaledLineName(line, factor, productNames, locale)}
                      {line.note !== null && <span className="text-text-muted">, {line.note}</span>}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
