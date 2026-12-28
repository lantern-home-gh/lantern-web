// number-stepper.tsx: a count changed one at a time, − value + on a muted pill, the value announced as it changes:
// how often a chore comes round, or the stars it earns.
"use client";

import { MinusIcon, PlusIcon } from "lucide-react";
import { IconButton } from "@/components/icon-button";

export interface NumberStepperProps {
  readonly value: number;
  readonly onChange: (value: number) => void;
  readonly min: number;
  readonly max: number;
  /** Names the group: "How often". */
  readonly label: string;
  /** The value in words: "Every 2 weeks", "★ 3". */
  readonly valueText: string;
  /** Names the button that takes one away. */
  readonly fewerLabel: string;
  /** Names the button that adds one. */
  readonly moreLabel: string;
}

/** The stepper; its buttons stop at the bounds and stay focusable there, so one pressed to its bound keeps the focus. */
export function NumberStepper({
  value,
  onChange,
  min,
  max,
  label,
  valueText,
  fewerLabel,
  moreLabel,
}: NumberStepperProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex items-center gap-1 self-start rounded-pill bg-surface-muted p-1"
    >
      <IconButton
        label={fewerLabel}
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
        className="min-w-20 px-2 text-center text-body font-extrabold tabular-nums"
      >
        {valueText}
      </span>
      <IconButton
        label={moreLabel}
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
