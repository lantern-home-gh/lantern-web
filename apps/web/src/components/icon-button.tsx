// icon-button.tsx: a square button that shows only an icon, so it always carries a label for screen readers.
"use client";

import type { ComponentProps } from "react";
import { FocusableButton } from "@/components/focusable-button";
import type { Button } from "@/components/ui/button";

export type IconButtonProps = Omit<
  ComponentProps<typeof Button>,
  "size" | "aria-label" | "focusableWhenDisabled"
> & {
  /** What it does; also the tooltip. */
  readonly label: string;
  /** sm 32 px, default 36 px, lg 40 px; the display raises each to 56 px. */
  readonly size?: "sm" | "default" | "lg";
  /**
   * Keeps it focusable while `disabled`, as a {@link FocusableButton} is: for a button that can turn unavailable while
   * someone is on it, such as Next at the last photo or − at a stepper's least. Off by default, but for one that takes
   * `pending`, whose spinner takes its icon's place.
   */
  readonly focusableWhenDisabled?: boolean;
};

/**
 * A Button in its icon sizes, with a required accessible name.
 *
 * NOTE: always a `FocusableButton`, focusable while disabled only when asked, so a caller that switches
 * `focusableWhenDisabled` keeps the same element rather than remounting it, which would drop the focus too.
 */
export function IconButton({
  label,
  size = "default",
  variant = "ghost",
  pending,
  focusableWhenDisabled = pending !== undefined,
  ...props
}: IconButtonProps) {
  const iconSize = size === "default" ? "icon" : (`icon-${size}` as const);
  return (
    <FocusableButton
      size={iconSize}
      variant={variant}
      aria-label={label}
      title={label}
      pending={pending}
      {...props}
      focusableWhenDisabled={focusableWhenDisabled}
    />
  );
}
