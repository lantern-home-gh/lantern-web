// accent-picker.tsx: the household's accent (SPEC 8.12): six swatches as radio buttons, each in its colour for the
// current theme and named, with a check on the chosen one, so colour is never the only signal.
"use client";

import { ACCENTS, type Accent } from "@app/shared";
import { CheckIcon } from "lucide-react";
import { useId } from "react";
import { cn } from "@/lib/utils";

export interface AccentPickerProps {
  readonly label: string;
  readonly value: Accent;
  readonly onValueChange: (accent: Accent) => void;
  /** Each accent's name, for its radio button. */
  readonly accentName: (accent: Accent) => string;
  readonly className?: string;
}

/** The swatches, in a fieldset named by the label. */
export function AccentPicker({
  label,
  value,
  onValueChange,
  accentName,
  className,
}: AccentPickerProps) {
  const nameId = useId();
  return (
    <fieldset className={cn("flex flex-col gap-2", className)}>
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {ACCENTS.map((accent) => {
          const checked = accent === value;
          return (
            <label
              key={accent}
              data-slot="touch"
              className="relative flex size-8 cursor-pointer items-center justify-center rounded-full ring-offset-2 ring-offset-background has-focus-visible:ring-2 has-focus-visible:ring-ring"
              style={{ backgroundColor: `var(--accent-${accent})` }}
            >
              <input
                type="radio"
                name={nameId}
                value={accent}
                checked={checked}
                onChange={() => {
                  onValueChange(accent);
                }}
                // Covers the swatch, invisible: the swatch is the radio's hit area.
                className="absolute inset-0 size-full cursor-pointer appearance-none rounded-full opacity-0"
                aria-label={accentName(accent)}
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
