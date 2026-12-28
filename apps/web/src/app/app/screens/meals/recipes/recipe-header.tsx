// recipe-header.tsx: the row above a recipe's page (the app's Meals title, Week | Recipes, and All recipes), and the
// page a recipe's address shows while the recipe loads or when it can't.
"use client";

import { ChevronLeftIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Bone, LoadingSkeleton } from "@/components/loading-skeletons";
import { Button } from "@/components/ui/button";
import { navigate, screenPath, type Surface } from "@/lib/navigation";
import { MealsTabs } from "../meals-tabs";
import { recipeFailure } from "./recipe-failure";

/**
 * The row above a recipe: in the app the Meals title, then Week | Recipes and All recipes, back to the recipe box.
 *
 * Side effects: All recipes pushes the box's address.
 */
export function RecipePageHeader({ surface }: { readonly surface: Surface }) {
  const t = useTranslations("app.recipes");
  const meals = useTranslations("app.meals");
  return (
    <div className="flex flex-wrap items-center gap-3">
      {surface === "app" && <h1 className="text-title">{meals("title")}</h1>}
      <MealsTabs surface={surface} active="recipes" />
      <Button
        variant="ghost"
        className="font-bold text-primary"
        onClick={() => {
          navigate(screenPath(surface, "meals", "recipes"));
        }}
      >
        <ChevronLeftIcon data-icon="inline-start" />
        {t("back")}
      </Button>
    </div>
  );
}

export interface RecipeNotLoadedProps {
  readonly surface: Surface;
  /** Whether the recipe is still loading. */
  readonly pending: boolean;
  /** What its read threw, once it has failed. */
  readonly error: unknown;
}

/**
 * A recipe's page, or its editor's, before the recipe is there: the header and its way back, over a line saying it's
 * loading, gone from the box, not a recipe's address, or unavailable for now (`recipeFailure`).
 */
export function RecipeNotLoaded({ surface, pending, error }: RecipeNotLoadedProps) {
  const t = useTranslations("app.recipes.notLoaded");
  return (
    <section className="flex flex-col gap-4">
      <RecipePageHeader surface={surface} />
      {pending ? (
        // The recipe's page as it will stand: its photo beside its title and details.
        <LoadingSkeleton label={t("loading")} className="flex-row flex-wrap gap-6">
          <Bone className="aspect-[4/3] max-w-115 min-w-0 flex-[1_1_22rem] rounded-card" />
          <div className="flex min-w-0 flex-[999_1_22rem] flex-col gap-3">
            <Bone className="h-8 w-2/3" />
            <Bone className="h-4 w-1/2" />
            <Bone className="h-4 w-5/6" />
          </div>
        </LoadingSkeleton>
      ) : (
        <p role="status" className="text-body text-text-muted">
          {t(recipeFailure(error))}
        </p>
      )}
    </section>
  );
}
