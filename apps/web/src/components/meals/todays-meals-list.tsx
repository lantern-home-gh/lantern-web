// todays-meals-list.tsx: a day's meals by slot, tonight's dinner marked, for the display's header dialog and its
// Today panel; the dialog adds a way into each recipe.
"use client";

import { Button } from "@/components/ui/button";

/** A slot and its meals, as the list shows them. */
export interface TodaysMealsRow {
  /** The slot's id. */
  readonly id: string;
  /** The slot's name. */
  readonly name: string;
  /** Whether it is tonight's dinner, which is marked. */
  readonly tonight: boolean;
  /** Its meals: the recipe's title or the text, and the recipe to open, if there is one. */
  readonly meals: readonly {
    readonly id: string;
    readonly title: string;
    readonly recipeId: string | null;
  }[];
}

export interface TodaysMealsListProps {
  readonly rows: readonly TodaysMealsRow[];
  /** The mark on tonight's dinner. */
  readonly tonightLabel: string;
  /** Opens a meal's recipe; without it, a meal is only its title. */
  readonly onOpenRecipe?: (recipeId: string) => void;
  /** The open button's label, when `onOpenRecipe` is given. */
  readonly openLabel?: string;
}

/** The slots in order, each name in muted caption over its meals in semibold; dinner carries a solid Tonight pill. */
export function TodaysMealsList({
  rows,
  tonightLabel,
  onOpenRecipe,
  openLabel,
}: TodaysMealsListProps) {
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-col gap-1">
          <span className="flex items-center gap-2 text-caption font-bold text-text-muted">
            {row.name}
            {row.tonight && (
              <span className="rounded-pill bg-primary px-2 py-0.5 text-primary-foreground">
                {tonightLabel}
              </span>
            )}
          </span>
          <ul className="flex flex-col gap-1">
            {row.meals.map(({ id, title, recipeId }) => (
              <li
                key={id}
                className="flex items-center justify-between gap-2 text-body font-semibold"
              >
                <span className="min-w-0 truncate">{title}</span>
                {onOpenRecipe !== undefined && recipeId !== null && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onOpenRecipe(recipeId);
                    }}
                  >
                    {openLabel}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
