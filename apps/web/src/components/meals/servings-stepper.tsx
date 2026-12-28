// servings-stepper.tsx: how many a recipe is being cooked for, one more or one fewer at a time, which scales its
// ingredients. The count is announced as it changes.
"use client";

import { MinusIcon, PlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { IconButton } from "@/components/icon-button";

export interface ServingsStepperProps {
  readonly value: number;
  readonly onChange: (value: number) => void;
  readonly min?: number;
  readonly max?: number;
}

/**
 * − Serves N + on a muted pill; the buttons stop at the bounds (1 to 100, as recipes allow) and stay focusable there,
 * so one pressed to its bound keeps the focus.
 */
export function ServingsStepper({ value, onChange, min = 1, max = 100 }: ServingsStepperProps) {
  const t = useTranslations("app.recipes.servings");
  return (
    <div
      role="group"
      aria-label={t("label")}
      className="flex items-center gap-1 rounded-pill bg-surface-muted p-1"
    >
      <IconButton
        label={t("fewer")}
        size="sm"
        variant="outline"
        className="rounded-pill bg-surface"
        focusableWhenDisabled
        disabled={value <= min}
        onClick={() => {
          onChange(Math.max(min, value - 1));
        }}
      >
        <MinusIcon />
      </IconButton>
      <span
        aria-live="polite"
        className="min-w-20 text-center text-body font-extrabold tabular-nums"
      >
        {t("value", { count: value })}
      </span>
      <IconButton
        label={t("more")}
        size="sm"
        variant="outline"
        className="rounded-pill bg-surface"
        focusableWhenDisabled
        disabled={value >= max}
        onClick={() => {
          onChange(Math.min(max, value + 1));
        }}
      >
        <PlusIcon />
      </IconButton>
    </div>
  );
}
