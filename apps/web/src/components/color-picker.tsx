// color-picker.tsx: choosing a member's colour from the 12-entry palette (SPEC Section 8.12).

// A radio group of swatches, each named after its colour, with the chosen one marked by a ring and a check so colour is
// never the only signal.
"use client";

import { MEMBER_COLORS, type MemberColor } from "@app/shared";
import { CheckIcon } from "lucide-react";
import { useId } from "react";
import { cn } from "@/lib/utils";

export interface ColorPickerProps {
  readonly value: MemberColor;
  readonly onValueChange: (value: MemberColor) => void;
  /** The group's visible heading. */
  readonly label: string;
  /** The visible name of each colour, for the swatch's accessible name. */
  readonly colorName: (color: MemberColor) => string;
  readonly className?: string;
}

/** Twelve 56 px swatches as native radios, so keyboard and screen reader behaviour come for free. */
export function ColorPicker({
  value,
  onValueChange,
  label,
  colorName,
  className,
}: ColorPickerProps) {
  const nameId = useId();
  return (
    <fieldset className={cn("flex flex-col gap-2", className)}>
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {MEMBER_COLORS.map((color) => {
          const checked = color === value;
          return (
            <label
              key={color}
              data-slot="touch"
              className="relative flex size-8 cursor-pointer items-center justify-center rounded-full ring-offset-2 ring-offset-background has-focus-visible:ring-2 has-focus-visible:ring-ring"
              style={{ backgroundColor: `var(--member-${color}-accent)` }}
            >
              <input
                type="radio"
                name={nameId}
                value={color}
                checked={checked}
                onChange={() => {
                  onValueChange(color);
                }}
                // Covers the swatch, invisible: the swatch is the radio's hit area, for people and for tests alike.
                className="absolute inset-0 size-full cursor-pointer appearance-none rounded-full opacity-0"
                aria-label={colorName(color)}
              />
              {checked && (
                <span
                  aria-hidden
                  className="flex size-5 items-center justify-center rounded-full bg-surface text-text shadow-card"
                >
                  <CheckIcon className="size-3.5" />
                </span>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
