// pin-pad.tsx: the PIN pad (SPEC Section 8.10): a large numeric keypad with dots showing how much of the PIN is in,
// a backspace, an unlock key, and a short shake when the PIN was wrong. Motion follows prefers-reduced-motion.
"use client";

import { CheckIcon, DeleteIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

export interface PinPadProps {
  /** The digits entered so far. */
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSubmit: () => void;
  /** Counts up on every wrong PIN; each change shakes the dots. */
  readonly errorCount?: number;
  /** The PIN is being checked: the keys wait, and the one that submits spins. */
  readonly pending?: boolean;
  /** The most digits a PIN has (and dots shown). */
  readonly maxLength?: number;
  /** The fewest digits that can be submitted. */
  readonly minLength?: number;
  readonly labels: {
    /** How much of the PIN is in, for screen readers, as the dots show it: "3 of 6 digits". */
    readonly entered: (count: number, max: number) => string;
    readonly submit: string;
    readonly backspace: string;
  };
  readonly className?: string;
}

/**
 * The pad. The dots are a status region whose words, for screen readers only, say how many digits are in, so each
 * digit typed or taken off is announced without saying which.
 */
export function PinPad({
  value,
  onChange,
  onSubmit,
  errorCount = 0,
  pending = false,
  maxLength = 6,
  minLength = 4,
  labels,
  className,
}: PinPadProps) {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  return (
    <div className={cn("flex flex-col items-center gap-5", className)}>
      <div
        // Remounted on every wrong PIN, so the shake plays again from the start.
        key={errorCount}
        role="status"
        className={cn("flex gap-3", errorCount > 0 && "animate-shake")}
        data-length={value.length}
      >
        {/* The region's words, not a label: a live region announces its content as it changes, not its name. */}
        <span className="sr-only">{labels.entered(value.length, maxLength)}</span>
        {Array.from({ length: maxLength }, (_, index) => (
          <span
            key={index}
            aria-hidden
            className={cn(
              "size-3 rounded-full border border-foreground transition-colors",
              index < value.length ? "bg-foreground" : "bg-transparent",
            )}
          />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3">
        {keys.map((key) => (
          <Key
            key={key}
            label={key}
            disabled={pending || value.length >= maxLength}
            onPress={() => {
              onChange(value + key);
            }}
          />
        ))}
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          className="size-14 rounded-full [&_svg:not([class*='size-'])]:size-5"
          aria-label={labels.backspace}
          disabled={pending || value.length === 0}
          onClick={() => {
            onChange(value.slice(0, -1));
          }}
        >
          <DeleteIcon />
        </Button>
        <Key
          label="0"
          disabled={pending || value.length >= maxLength}
          onPress={() => {
            onChange(`${value}0`);
          }}
        />
        <Button
          type="button"
          size="icon-lg"
          className="size-14 rounded-full [&_svg:not([class*='size-'])]:size-5"
          aria-label={labels.submit}
          pending={pending}
          disabled={value.length < minLength}
          onClick={onSubmit}
        >
          <CheckIcon />
        </Button>
      </div>
    </div>
  );
}

/** One digit key. */
function Key({
  label,
  disabled,
  onPress,
}: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="icon-lg"
      // Round keys a thumb can't miss: 56 px on a phone, 84 at the display's scale.
      className="size-14 rounded-full text-xl font-medium"
      disabled={disabled}
      onClick={onPress}
    >
      {label}
    </Button>
  );
}
