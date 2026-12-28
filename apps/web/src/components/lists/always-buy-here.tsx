// always-buy-here.tsx: the Always buy here switch under a grocery item's store, which makes that store its product's,
// with a line saying what it does and any error.
"use client";

import { useId } from "react";
import { Switch } from "@/components/ui/switch";

export interface AlwaysBuyHereProps {
  readonly label: string;
  /** What it does, naming the product and the store. */
  readonly description: string;
  readonly checked: boolean;
  /** While its change is being saved. */
  readonly disabled?: boolean;
  /** Shown under the description and announced, after a change that couldn't be saved. */
  readonly error?: string;
  readonly onCheckedChange: (checked: boolean) => void;
}

/** The switch row. */
export function AlwaysBuyHereSwitch({
  label,
  description,
  checked,
  disabled = false,
  error,
  onCheckedChange,
}: AlwaysBuyHereProps) {
  const id = useId();
  return (
    <div className="flex items-center gap-3">
      <span className="flex min-w-0 flex-1 flex-col">
        <span id={`${id}-label`} className="text-sm font-semibold">
          {label}
        </span>
        <span id={`${id}-description`} className="text-caption text-text-muted">
          {description}
        </span>
        {error !== undefined && (
          <span role="alert" className="text-caption text-member-coral-ink">
            {error}
          </span>
        )}
      </span>
      <Switch
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-description`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
}
