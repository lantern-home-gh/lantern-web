// meals-chip.tsx: today's meals in a display's header: a pill like the countdown's that names one meal, tonight's
// dinner first, and opens the day's meals; standing tall, it shrinks to an icon and the day's count.
"use client";

import { UtensilsIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface MealsChipProps {
  /** The meal it names, such as "Tonight: Tacos +1". */
  readonly text: string;
  /** How many meals today, shown instead of the text in portrait. */
  readonly count: number;
  /** Its accessible name, holding both the text and the count, since either may be what shows. */
  readonly label: string;
  readonly onClick: () => void;
  readonly className?: string;
}

/** The chip: a white outline pill in semibold behind a utensils icon, on one line, truncating a long title. */
export function MealsChip({ text, count, label, onClick, className }: MealsChipProps) {
  return (
    <Button
      type="button"
      variant="outline"
      aria-label={label}
      className={cn("max-w-full min-w-0 shrink rounded-full bg-surface font-semibold", className)}
      onClick={onClick}
    >
      <UtensilsIcon data-icon="inline-start" />
      <span className="truncate portrait:hidden">{text}</span>
      <span className="hidden tabular-nums portrait:inline">{count}</span>
    </Button>
  );
}
