// segmented-control.tsx: one choice out of a few, shown as joined pills: the calendar's view switcher, the gallery's
// size picker, settings with three options. Built on ToggleGroup with a single value that can't be cleared.
"use client";

import type { ReactNode } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export interface SegmentedOption<Value extends string> {
  readonly value: Value;
  readonly label: ReactNode;
}

export interface SegmentedControlProps<Value extends string> {
  readonly value: Value;
  readonly onValueChange: (value: Value) => void;
  readonly options: readonly SegmentedOption<Value>[];
  /** Names the control for screen readers. */
  readonly label: string;
  readonly size?: "default" | "sm";
  readonly className?: string;
}

/**
 * Joined pills of which exactly one is selected, in semibold on the surface colour. The selected one is inverted, the
 * text colour as its fill and the page colour as its text, as the design canvas presses a pill: the toggle's own
 * pressed fill (the muted surface) differed from white by 1.17:1, under the 3:1 a state needs. Tapping the selected
 * one keeps it selected.
 */
export function SegmentedControl<Value extends string>({
  value,
  onValueChange,
  options,
  label,
  size = "default",
  className,
}: SegmentedControlProps<Value>) {
  return (
    <ToggleGroup
      value={[value]}
      onValueChange={(values: unknown[]) => {
        // Base UI reports the pressed items; with one allowed, a tap on the selected item sends an empty list.
        const next = values[0];
        if (typeof next === "string" && next !== value) onValueChange(next as Value);
      }}
      variant="outline"
      size={size}
      spacing={0}
      aria-label={label}
      className={className}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="bg-surface font-semibold aria-pressed:bg-foreground aria-pressed:text-background"
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
