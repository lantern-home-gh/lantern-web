// meals-tabs.tsx: the Meals screen's two views, the week and the recipe box, as one segmented control in each view's
// toolbar. Switching pushes the view's address, built for the surface (screenPath).
"use client";

import { useTranslations } from "next-intl";
import { SegmentedControl } from "@/components/segmented-control";
import { navigate, screenPath, type Surface } from "@/lib/navigation";

/** Week | Recipes. */
export function MealsTabs({
  surface,
  active,
}: {
  readonly surface: Surface;
  readonly active: "week" | "recipes";
}) {
  const t = useTranslations("app.meals.views");
  return (
    <SegmentedControl
      label={t("label")}
      size="sm"
      value={active}
      onValueChange={(view) => {
        if (view !== active) {
          navigate(
            view === "week"
              ? screenPath(surface, "meals")
              : screenPath(surface, "meals", "recipes"),
          );
        }
      }}
      options={[
        { value: "week", label: t("week") },
        { value: "recipes", label: t("recipes") },
      ]}
    />
  );
}
